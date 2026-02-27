package netcdf

import (
	"bytes"
	"encoding/json"
	"fmt"
	"math"
	"reflect"
	"strconv"

	nc "github.com/batchatco/go-native-netcdf/netcdf"
	ncapi "github.com/batchatco/go-native-netcdf/netcdf/api"
)

// Dimension describes a NetCDF dimension.
type Dimension struct {
	Name   string `json:"name"`
	Length uint64 `json:"length"`
}

// Attribute is a name-value pair.
type Attribute struct {
	Name  string `json:"name"`
	Value any    `json:"value"`
	Type  string `json:"type"`
}

// VarInfo describes a variable without loading its data.
type VarInfo struct {
	Name       string      `json:"name"`
	Type       string      `json:"type"`
	Dimensions []string    `json:"dimensions"`
	Shape      []int64     `json:"shape"`
	Attributes []Attribute `json:"attributes"`
}

// FileMetadata is the full metadata for a NetCDF file.
type FileMetadata struct {
	Dimensions []Dimension `json:"dimensions"`
	Variables  []VarInfo   `json:"variables"`
	Attributes []Attribute `json:"attributes"`
}

// SliceRequest specifies which hyperslab to extract.
type SliceRequest struct {
	// For each dimension, the index to fix at. -1 means "take all" (this is a visualized axis).
	// Exactly 2 dimensions should have -1; the rest are fixed indices.
	DimIndices map[string]int64
	// MaxWidth/MaxHeight limit the output resolution. 0 means no limit.
	MaxWidth  int
	MaxHeight int
}

// SliceResult is a 2D data slice ready for visualization.
type SliceResult struct {
	Width  int       `json:"width"`
	Height int       `json:"height"`
	DimX   string    `json:"dimX"`
	DimY   string    `json:"dimY"`
	CoordX []float64 `json:"coordX,omitempty"`
	CoordY []float64 `json:"coordY,omitempty"`
	Data   []float64 `json:"data"` // row-major, Height x Width
	Min    float64   `json:"min"`
	Max    float64   `json:"max"`
}

// Stats holds summary statistics for a variable or slice.
type Stats struct {
	Min    float64 `json:"min"`
	Max    float64 `json:"max"`
	Mean   float64 `json:"mean"`
	StdDev float64 `json:"stddev"`
	Count  int64   `json:"count"`
}

// HistogramBin is a single bin of a histogram.
type HistogramBin struct {
	Min   float64 `json:"min"`
	Max   float64 `json:"max"`
	Count int64   `json:"count"`
}

// Histogram is the result of binning a variable's data.
type Histogram struct {
	Bins       []HistogramBin `json:"bins"`
	TotalCount int64          `json:"totalCount"`
}

// LineResult is a 1D slice of data along a single dimension.
type LineResult struct {
	Axis   string    `json:"axis"`
	Coords []float64 `json:"coords,omitempty"`
	Values []float64 `json:"values"`
	Min    float64   `json:"min"`
	Max    float64   `json:"max"`
}

// File wraps an opened NetCDF file.
type File struct {
	group ncapi.Group
	path  string
}

// Open opens a NetCDF file (auto-detects CDF vs HDF5).
func Open(path string) (*File, error) {
	g, err := nc.Open(path)
	if err != nil {
		return nil, fmt.Errorf("failed to open %s: %w", path, err)
	}
	return &File{group: g, path: path}, nil
}

// Close releases resources.
func (f *File) Close() {
	if f.group != nil {
		f.group.Close()
	}
}

// Metadata extracts all dimensions, variables, and global attributes.
func (f *File) Metadata() (*FileMetadata, error) {
	// Initialize slices so JSON encodes as [] not null
	meta := &FileMetadata{
		Dimensions: []Dimension{},
		Variables:  []VarInfo{},
		Attributes: []Attribute{},
	}

	// Dimensions
	for _, name := range f.group.ListDimensions() {
		size, ok := f.group.GetDimension(name)
		if !ok {
			continue
		}
		meta.Dimensions = append(meta.Dimensions, Dimension{Name: name, Length: size})
	}

	// Global attributes
	if attrs := readAttributes(f.group.Attributes()); attrs != nil {
		meta.Attributes = attrs
	}

	// Variables
	for _, name := range f.group.ListVariables() {
		vg, err := f.group.GetVarGetter(name)
		if err != nil {
			continue
		}
		varAttrs := readAttributes(vg.Attributes())
		if varAttrs == nil {
			varAttrs = []Attribute{}
		}
		info := VarInfo{
			Name:       name,
			Type:       vg.Type(),
			Dimensions: vg.Dimensions(),
			Shape:      vg.Shape(),
			Attributes: varAttrs,
		}
		meta.Variables = append(meta.Variables, info)
	}

	return meta, nil
}

// ReadSlice2D extracts a 2D slice from a variable.
// The request specifies which dimension indices to fix; the remaining 2 free
// dimensions become the X and Y axes of the result.
func (f *File) ReadSlice2D(varName string, req SliceRequest) (*SliceResult, error) {
	vg, err := f.group.GetVarGetter(varName)
	if err != nil {
		return nil, fmt.Errorf("variable %q not found: %w", varName, err)
	}

	dims := vg.Dimensions()
	shape := vg.Shape()

	if len(dims) < 2 {
		return nil, fmt.Errorf("variable %q has %d dimensions, need at least 2", varName, len(dims))
	}

	// Determine which 2 dimensions are free (visualized).
	// Free dims are those not specified in req.DimIndices, or specified as -1.
	begin := make([]int64, len(dims))
	end := make([]int64, len(dims))
	var freeDims []int // indices into dims
	for i, dName := range dims {
		idx, specified := req.DimIndices[dName]
		if !specified || idx < 0 {
			// Free dimension — take all
			begin[i] = 0
			end[i] = shape[i]
			freeDims = append(freeDims, i)
		} else {
			// Fixed dimension — single index
			if idx >= shape[i] {
				idx = shape[i] - 1
			}
			begin[i] = idx
			end[i] = idx + 1
		}
	}

	// Default: if no request provided, use last 2 dims
	if len(freeDims) == 0 {
		n := len(dims)
		freeDims = []int{n - 2, n - 1}
		begin[n-2] = 0
		end[n-2] = shape[n-2]
		begin[n-1] = 0
		end[n-1] = shape[n-1]
		// Fix all other dims at 0
		for i := 0; i < n-2; i++ {
			begin[i] = 0
			end[i] = 1
		}
	}

	if len(freeDims) < 2 {
		return nil, fmt.Errorf("need at least 2 free dimensions, got %d", len(freeDims))
	}
	// Use the first two free dims as Y and X
	yDim := freeDims[0]
	xDim := freeDims[1]
	height := int(shape[yDim])
	width := int(shape[xDim])

	// Determine if any dimensions are fixed (have non-zero begin).
	// go-native-netcdf's GetSliceMD ignores begin offsets for HDF5
	// multi-dimensional variables, so we must read all data and extract manually.
	hasFixedDims := len(freeDims) < len(dims)

	var flat []float64
	if hasFixedDims {
		raw, err := vg.Values()
		if err != nil {
			return nil, fmt.Errorf("failed to read data: %w", err)
		}
		allData := toFloat64Slice(raw)
		flat = extractSlice2D(allData, shape, begin, yDim, xDim)
	} else {
		raw, err := vg.GetSliceMD(begin, end)
		if err != nil {
			return nil, fmt.Errorf("failed to read slice: %w", err)
		}
		flat = toFloat64Slice(raw)
		if len(flat) != height*width {
			if len(flat) >= height*width {
				flat = flat[:height*width]
			} else {
				return nil, fmt.Errorf("data size mismatch: got %d values, expected %dx%d=%d",
					len(flat), height, width, height*width)
			}
		}
	}

	fillVal, hasFill := getFillValue(vg)
	replaceFillWithNaN(flat, fillVal, hasFill)

	// Try to read coordinate values for the free dimensions
	coordY := readCoordValues(f.group, dims[yDim], begin[yDim], end[yDim])
	coordX := readCoordValues(f.group, dims[xDim], begin[xDim], end[xDim])

	// Downsample if needed, computing min/max in the same pass
	var min, max float64
	needsDownsample := (req.MaxWidth > 0 && width > req.MaxWidth) || (req.MaxHeight > 0 && height > req.MaxHeight)
	if needsDownsample {
		flat, width, height, coordX, coordY, min, max = downsampleWithMinMax(flat, width, height, coordX, coordY, req.MaxWidth, req.MaxHeight)
	} else {
		min, max = computeMinMax(flat)
	}

	return &SliceResult{
		Width:  width,
		Height: height,
		DimX:   dims[xDim],
		DimY:   dims[yDim],
		CoordX: coordX,
		CoordY: coordY,
		Data:   flat,
		Min:    min,
		Max:    max,
	}, nil
}

// extractSlice2D extracts a 2D slice from a flat multi-dimensional array.
// begin specifies the fixed index for each dimension (0 for free dims).
// yDim and xDim are the indices of the two free dimensions.
func extractSlice2D(allData []float64, shape []int64, begin []int64, yDim, xDim int) []float64 {
	ndim := len(shape)
	strides := make([]int64, ndim)
	strides[ndim-1] = 1
	for i := ndim - 2; i >= 0; i-- {
		strides[i] = strides[i+1] * shape[i+1]
	}

	height := int(shape[yDim])
	width := int(shape[xDim])
	out := make([]float64, height*width)

	// Base offset from all fixed dimensions
	baseOffset := int64(0)
	for d := 0; d < ndim; d++ {
		if d != yDim && d != xDim {
			baseOffset += begin[d] * strides[d]
		}
	}

	for r := 0; r < height; r++ {
		for c := 0; c < width; c++ {
			idx := baseOffset + int64(r)*strides[yDim] + int64(c)*strides[xDim]
			out[r*width+c] = allData[idx]
		}
	}

	return out
}

// computeMinMax finds min/max of a float64 slice, skipping NaN and Inf.
func computeMinMax(data []float64) (float64, float64) {
	min, max := math.Inf(1), math.Inf(-1)
	for _, v := range data {
		if math.IsNaN(v) || math.IsInf(v, 0) {
			continue
		}
		if v < min {
			min = v
		}
		if v > max {
			max = v
		}
	}
	return min, max
}

// downsampleWithMinMax reduces a 2D grid to fit within maxW x maxH using
// nearest-neighbor sampling, computing min/max of the downsampled data in
// the same pass (avoids a separate O(N) scan of the full-res array).
// Source column indices are precomputed to avoid per-pixel float math.
func downsampleWithMinMax(data []float64, w, h int, coordX, coordY []float64, maxW, maxH int) ([]float64, int, int, []float64, []float64, float64, float64) {
	newW := w
	newH := h
	if maxW > 0 && newW > maxW {
		newW = maxW
	}
	if maxH > 0 && newH > maxH {
		newH = maxH
	}

	strideX := float64(w) / float64(newW)
	strideY := float64(h) / float64(newH)

	// Precompute source column indices once
	srcCols := make([]int, newW)
	for c := 0; c < newW; c++ {
		sc := int(float64(c) * strideX)
		if sc >= w {
			sc = w - 1
		}
		srcCols[c] = sc
	}

	out := make([]float64, newW*newH)
	min, max := math.Inf(1), math.Inf(-1)

	for r := 0; r < newH; r++ {
		srcR := int(float64(r) * strideY)
		if srcR >= h {
			srcR = h - 1
		}
		srcRowOff := srcR * w
		dstRowOff := r * newW
		for c := 0; c < newW; c++ {
			v := data[srcRowOff+srcCols[c]]
			out[dstRowOff+c] = v
			if !math.IsNaN(v) {
				if v < min {
					min = v
				}
				if v > max {
					max = v
				}
			}
		}
	}

	// Downsample coordinates
	var newCoordX []float64
	if coordX != nil {
		newCoordX = make([]float64, newW)
		for c := 0; c < newW; c++ {
			sc := srcCols[c]
			if sc >= len(coordX) {
				sc = len(coordX) - 1
			}
			newCoordX[c] = coordX[sc]
		}
	}

	var newCoordY []float64
	if coordY != nil {
		newCoordY = make([]float64, newH)
		for r := 0; r < newH; r++ {
			srcR := int(float64(r) * strideY)
			if srcR >= len(coordY) {
				srcR = len(coordY) - 1
			}
			newCoordY[r] = coordY[srcR]
		}
	}

	return out, newW, newH, newCoordX, newCoordY, min, max
}

// getFillValue reads _FillValue or missing_value from a variable's attributes.
// Returns the fill value as float64 and true if found, or 0 and false.
func getFillValue(vg ncapi.VarGetter) (float64, bool) {
	attrs := vg.Attributes()
	if attrs == nil {
		return 0, false
	}
	for _, key := range []string{"_FillValue", "missing_value"} {
		val, ok := safeGetAttrValue(attrs, key)
		if !ok {
			continue
		}
		switch v := val.(type) {
		case float64:
			return v, true
		case float32:
			return float64(v), true
		case int64:
			return float64(v), true
		case int32:
			return float64(v), true
		case int16:
			return float64(v), true
		case int8:
			return float64(v), true
		case uint8:
			return float64(v), true
		case uint16:
			return float64(v), true
		case uint32:
			return float64(v), true
		case uint64:
			return float64(v), true
		case []float64:
			if len(v) > 0 {
				return v[0], true
			}
		case []float32:
			if len(v) > 0 {
				return float64(v[0]), true
			}
		}
	}
	return 0, false
}

// replaceFillWithNaN replaces fill/missing values with NaN in-place.
func replaceFillWithNaN(data []float64, fillValue float64, hasFill bool) {
	if !hasFill {
		return
	}
	for i, v := range data {
		if v == fillValue {
			data[i] = math.NaN()
		}
	}
}

// MarshalJSON implements custom JSON encoding for SliceResult.
// Encodes NaN data values as JSON null instead of producing invalid JSON.
func (s SliceResult) MarshalJSON() ([]byte, error) {
	var buf bytes.Buffer
	buf.Grow(len(s.Data)*8 + 512)

	buf.WriteString(`{"width":`)
	buf.WriteString(strconv.Itoa(s.Width))
	buf.WriteString(`,"height":`)
	buf.WriteString(strconv.Itoa(s.Height))
	buf.WriteString(`,"dimX":`)
	dimXJSON, _ := json.Marshal(s.DimX)
	buf.Write(dimXJSON)
	buf.WriteString(`,"dimY":`)
	dimYJSON, _ := json.Marshal(s.DimY)
	buf.Write(dimYJSON)

	if s.CoordX != nil {
		buf.WriteString(`,"coordX":`)
		coordJSON, _ := json.Marshal(s.CoordX)
		buf.Write(coordJSON)
	}
	if s.CoordY != nil {
		buf.WriteString(`,"coordY":`)
		coordJSON, _ := json.Marshal(s.CoordY)
		buf.Write(coordJSON)
	}

	buf.WriteString(`,"data":[`)
	scratch := make([]byte, 0, 32)
	for i, v := range s.Data {
		if i > 0 {
			buf.WriteByte(',')
		}
		if math.IsNaN(v) {
			buf.WriteString("null")
		} else {
			scratch = strconv.AppendFloat(scratch[:0], v, 'g', -1, 64)
			buf.Write(scratch)
		}
	}
	buf.WriteString(`],"min":`)
	buf.Write(strconv.AppendFloat(nil, s.Min, 'g', -1, 64))
	buf.WriteString(`,"max":`)
	buf.Write(strconv.AppendFloat(nil, s.Max, 'g', -1, 64))
	buf.WriteByte('}')

	return buf.Bytes(), nil
}

// MarshalJSON implements custom JSON encoding for LineResult.
// Encodes NaN values as JSON null.
func (s LineResult) MarshalJSON() ([]byte, error) {
	var buf bytes.Buffer
	buf.Grow(len(s.Values)*8 + 256)

	buf.WriteString(`{"axis":`)
	axisJSON, _ := json.Marshal(s.Axis)
	buf.Write(axisJSON)

	if s.Coords != nil {
		buf.WriteString(`,"coords":`)
		coordJSON, _ := json.Marshal(s.Coords)
		buf.Write(coordJSON)
	}

	buf.WriteString(`,"values":[`)
	scratch := make([]byte, 0, 32)
	for i, v := range s.Values {
		if i > 0 {
			buf.WriteByte(',')
		}
		if math.IsNaN(v) {
			buf.WriteString("null")
		} else {
			scratch = strconv.AppendFloat(scratch[:0], v, 'g', -1, 64)
			buf.Write(scratch)
		}
	}
	buf.WriteString(`],"min":`)
	buf.Write(strconv.AppendFloat(nil, s.Min, 'g', -1, 64))
	buf.WriteString(`,"max":`)
	buf.Write(strconv.AppendFloat(nil, s.Max, 'g', -1, 64))
	buf.WriteByte('}')

	return buf.Bytes(), nil
}

// sampleVariable reads data from a variable.
// Note: go-native-netcdf's GetSlice/GetSliceMD don't reliably support
// non-zero offsets for HDF5 multi-dimensional variables, so we read all data.
func sampleVariable(vg ncapi.VarGetter) (any, error) {
	return vg.Values()
}

// ComputeStats computes summary statistics for a variable's data.
func (f *File) ComputeStats(varName string) (*Stats, error) {
	vg, err := f.group.GetVarGetter(varName)
	if err != nil {
		return nil, fmt.Errorf("variable %q not found: %w", varName, err)
	}

	raw, err := sampleVariable(vg)
	if err != nil {
		return nil, fmt.Errorf("failed to read data: %w", err)
	}

	flat := toFloat64Slice(raw)
	fillVal, hasFill := getFillValue(vg)
	replaceFillWithNaN(flat, fillVal, hasFill)

	var sum, sumSq float64
	var count int64
	min, max := math.Inf(1), math.Inf(-1)

	for _, v := range flat {
		if math.IsNaN(v) || math.IsInf(v, 0) {
			continue
		}
		if v < min {
			min = v
		}
		if v > max {
			max = v
		}
		sum += v
		sumSq += v * v
		count++
	}

	if count == 0 {
		return &Stats{}, nil
	}

	mean := sum / float64(count)
	variance := sumSq/float64(count) - mean*mean
	stddev := math.Sqrt(math.Max(0, variance))

	return &Stats{
		Min:    min,
		Max:    max,
		Mean:   mean,
		StdDev: stddev,
		Count:  count,
	}, nil
}

// ComputeHistogram bins a variable's data into a histogram.
func (f *File) ComputeHistogram(varName string, numBins int) (*Histogram, error) {
	vg, err := f.group.GetVarGetter(varName)
	if err != nil {
		return nil, fmt.Errorf("variable %q not found: %w", varName, err)
	}

	raw, err := sampleVariable(vg)
	if err != nil {
		return nil, fmt.Errorf("failed to read data: %w", err)
	}

	flat := toFloat64Slice(raw)
	fillVal, hasFill := getFillValue(vg)
	replaceFillWithNaN(flat, fillVal, hasFill)

	// Find min/max first
	min, max := math.Inf(1), math.Inf(-1)
	for _, v := range flat {
		if math.IsNaN(v) || math.IsInf(v, 0) {
			continue
		}
		if v < min {
			min = v
		}
		if v > max {
			max = v
		}
	}
	if min >= max {
		return &Histogram{Bins: []HistogramBin{}, TotalCount: 0}, nil
	}

	if numBins <= 0 {
		numBins = 50
	}

	bins := make([]HistogramBin, numBins)
	binWidth := (max - min) / float64(numBins)
	for i := range bins {
		bins[i].Min = min + float64(i)*binWidth
		bins[i].Max = min + float64(i+1)*binWidth
	}

	var totalCount int64
	for _, v := range flat {
		if math.IsNaN(v) || math.IsInf(v, 0) {
			continue
		}
		idx := int((v - min) / binWidth)
		if idx >= numBins {
			idx = numBins - 1
		}
		if idx < 0 {
			idx = 0
		}
		bins[idx].Count++
		totalCount++
	}

	return &Histogram{Bins: bins, TotalCount: totalCount}, nil
}

// ReadLine1D extracts a 1D slice from a variable.
// All dimensions except one (the "axis") are fixed via dimIndices.
func (f *File) ReadLine1D(varName string, dimIndices map[string]int64) (*LineResult, error) {
	vg, err := f.group.GetVarGetter(varName)
	if err != nil {
		return nil, fmt.Errorf("variable %q not found: %w", varName, err)
	}

	dims := vg.Dimensions()
	shape := vg.Shape()

	// Determine which dimension is free (the one not in dimIndices)
	begin := make([]int64, len(dims))
	end := make([]int64, len(dims))
	freeDim := -1
	for i, dName := range dims {
		idx, specified := dimIndices[dName]
		if !specified {
			if freeDim != -1 {
				return nil, fmt.Errorf("multiple free dimensions; fix all but one")
			}
			freeDim = i
			begin[i] = 0
			end[i] = shape[i]
		} else {
			if idx >= shape[i] {
				idx = shape[i] - 1
			}
			begin[i] = idx
			end[i] = idx + 1
		}
	}

	if freeDim == -1 {
		return nil, fmt.Errorf("no free dimension found; leave one dimension out of dimIndices")
	}

	raw, err := vg.GetSliceMD(begin, end)
	if err != nil {
		return nil, fmt.Errorf("failed to read line: %w", err)
	}

	values := toFloat64Slice(raw)
	fillVal, hasFill := getFillValue(vg)
	replaceFillWithNaN(values, fillVal, hasFill)
	coords := readCoordValues(f.group, dims[freeDim], 0, shape[freeDim])

	min, max := math.Inf(1), math.Inf(-1)
	for _, v := range values {
		if math.IsNaN(v) {
			continue
		}
		if v < min {
			min = v
		}
		if v > max {
			max = v
		}
	}

	return &LineResult{
		Axis:   dims[freeDim],
		Coords: coords,
		Values: values,
		Min:    min,
		Max:    max,
	}, nil
}

// readAttributes extracts attributes from an AttributeMap into a slice.
// Uses recover because go-native-netcdf panics (via go-thrower) on some
// attribute types instead of returning errors.
func readAttributes(attrs ncapi.AttributeMap) []Attribute {
	if attrs == nil {
		return nil
	}
	var result []Attribute
	for _, key := range attrs.Keys() {
		attr := safeReadAttr(attrs, key)
		if attr != nil {
			result = append(result, *attr)
		}
	}
	return result
}

func safeReadAttr(attrs ncapi.AttributeMap, key string) *Attribute {
	// Read value and type separately — GetType panics more often than Get
	val, valOk := safeGetAttrValue(attrs, key)
	if !valOk {
		return nil
	}
	typeName := safeGetAttrType(attrs, key)
	// Ensure value is JSON-serializable — go-native-netcdf can return exotic types
	val = sanitizeAttrValue(val)
	return &Attribute{Name: key, Value: val, Type: typeName}
}

// sanitizeAttrValue ensures a value can be JSON-encoded.
// Handles NaN/Inf floats and exotic types from go-native-netcdf.
func sanitizeAttrValue(v any) any {
	if v == nil {
		return nil
	}
	switch val := v.(type) {
	case float64:
		if math.IsNaN(val) || math.IsInf(val, 0) {
			return nil
		}
		return val
	case float32:
		if math.IsNaN(float64(val)) || math.IsInf(float64(val), 0) {
			return nil
		}
		return val
	case string, bool, int, int8, int16, int32, int64,
		uint, uint8, uint16, uint32, uint64:
		return val
	case []float64:
		out := make([]any, len(val))
		for i, f := range val {
			if math.IsNaN(f) || math.IsInf(f, 0) {
				out[i] = nil
			} else {
				out[i] = f
			}
		}
		return out
	case []float32:
		out := make([]any, len(val))
		for i, f := range val {
			if math.IsNaN(float64(f)) || math.IsInf(float64(f), 0) {
				out[i] = nil
			} else {
				out[i] = f
			}
		}
		return out
	case []string, []int64, []int32, []int16, []int8,
		[]uint8, []uint16, []uint32, []uint64:
		return val
	default:
		return fmt.Sprintf("%v", val)
	}
}

func safeGetAttrValue(attrs ncapi.AttributeMap, key string) (val any, ok bool) {
	defer func() {
		if recover() != nil {
			val = "(unreadable)"
			ok = true
		}
	}()
	return attrs.Get(key)
}

func safeGetAttrType(attrs ncapi.AttributeMap, key string) (typeName string) {
	defer func() {
		if recover() != nil {
			typeName = "unknown"
		}
	}()
	typeName, _ = attrs.GetType(key)
	return
}

// readCoordValues tries to read coordinate values for a dimension.
// Many NetCDF files have a variable with the same name as the dimension.
func readCoordValues(g ncapi.Group, dimName string, begin, end int64) []float64 {
	vg, err := g.GetVarGetter(dimName)
	if err != nil {
		return nil
	}
	raw, err := vg.GetSlice(begin, end)
	if err != nil {
		return nil
	}
	return toFloat64Slice(raw)
}

// toFloat64Slice converts any typed slice from the netcdf library to a flat []float64.
// The library returns nested slices for multidimensional data (e.g. [][][]float32),
// so we handle common nested types with direct type switches (fast path) and fall
// back to reflect for exotic shapes.
func toFloat64Slice(v any) []float64 {
	// Fast paths for common nested types — avoids reflect entirely
	switch d := v.(type) {
	case []float64:
		return d
	case []float32:
		return convertFloat32(d)
	case [][]float32:
		return flattenFloat32_2D(d)
	case [][][]float32:
		return flattenFloat32_3D(d)
	case [][][][]float32:
		return flattenFloat32_4D(d)
	case [][]float64:
		return flattenFloat64_2D(d)
	case [][][]float64:
		return flattenFloat64_3D(d)
	case [][][][]float64:
		return flattenFloat64_4D(d)
	case []int64:
		return convertInt64(d)
	case []int32:
		return convertInt32(d)
	case []int16:
		return convertInt16(d)
	case []int8:
		return convertInt8(d)
	case []uint8:
		return convertUint8(d)
	case []uint16:
		return convertUint16(d)
	case []uint32:
		return convertUint32(d)
	case []uint64:
		return convertUint64(d)
	}

	// Slow fallback: use reflect for unknown nested shapes
	rv := reflect.ValueOf(v)
	if rv.Kind() != reflect.Slice {
		return nil
	}
	if rv.Len() > 0 && rv.Index(0).Kind() == reflect.Slice {
		var out []float64
		for i := 0; i < rv.Len(); i++ {
			out = append(out, toFloat64Slice(rv.Index(i).Interface())...)
		}
		return out
	}
	return nil
}

func convertFloat32(d []float32) []float64 {
	out := make([]float64, len(d))
	for i, v := range d {
		out[i] = float64(v)
	}
	return out
}

func flattenFloat32_2D(d [][]float32) []float64 {
	n := 0
	for _, row := range d {
		n += len(row)
	}
	out := make([]float64, 0, n)
	for _, row := range d {
		for _, v := range row {
			out = append(out, float64(v))
		}
	}
	return out
}

func flattenFloat32_3D(d [][][]float32) []float64 {
	n := 0
	for _, a := range d {
		for _, row := range a {
			n += len(row)
		}
	}
	out := make([]float64, 0, n)
	for _, a := range d {
		for _, row := range a {
			for _, v := range row {
				out = append(out, float64(v))
			}
		}
	}
	return out
}

func flattenFloat32_4D(d [][][][]float32) []float64 {
	n := 0
	for _, a := range d {
		for _, b := range a {
			for _, row := range b {
				n += len(row)
			}
		}
	}
	out := make([]float64, 0, n)
	for _, a := range d {
		for _, b := range a {
			for _, row := range b {
				for _, v := range row {
					out = append(out, float64(v))
				}
			}
		}
	}
	return out
}

func flattenFloat64_2D(d [][]float64) []float64 {
	n := 0
	for _, row := range d {
		n += len(row)
	}
	out := make([]float64, 0, n)
	for _, row := range d {
		out = append(out, row...)
	}
	return out
}

func flattenFloat64_3D(d [][][]float64) []float64 {
	n := 0
	for _, a := range d {
		for _, row := range a {
			n += len(row)
		}
	}
	out := make([]float64, 0, n)
	for _, a := range d {
		for _, row := range a {
			out = append(out, row...)
		}
	}
	return out
}

func flattenFloat64_4D(d [][][][]float64) []float64 {
	n := 0
	for _, a := range d {
		for _, b := range a {
			for _, row := range b {
				n += len(row)
			}
		}
	}
	out := make([]float64, 0, n)
	for _, a := range d {
		for _, b := range a {
			for _, row := range b {
				out = append(out, row...)
			}
		}
	}
	return out
}

func convertInt64(d []int64) []float64 {
	out := make([]float64, len(d))
	for i, v := range d {
		out[i] = float64(v)
	}
	return out
}

func convertInt32(d []int32) []float64 {
	out := make([]float64, len(d))
	for i, v := range d {
		out[i] = float64(v)
	}
	return out
}

func convertInt16(d []int16) []float64 {
	out := make([]float64, len(d))
	for i, v := range d {
		out[i] = float64(v)
	}
	return out
}

func convertInt8(d []int8) []float64 {
	out := make([]float64, len(d))
	for i, v := range d {
		out[i] = float64(v)
	}
	return out
}

func convertUint8(d []uint8) []float64 {
	out := make([]float64, len(d))
	for i, v := range d {
		out[i] = float64(v)
	}
	return out
}

func convertUint16(d []uint16) []float64 {
	out := make([]float64, len(d))
	for i, v := range d {
		out[i] = float64(v)
	}
	return out
}

func convertUint32(d []uint32) []float64 {
	out := make([]float64, len(d))
	for i, v := range d {
		out[i] = float64(v)
	}
	return out
}

func convertUint64(d []uint64) []float64 {
	out := make([]float64, len(d))
	for i, v := range d {
		out[i] = float64(v)
	}
	return out
}
