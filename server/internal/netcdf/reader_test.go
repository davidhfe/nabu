package netcdf

import (
	"testing"
)

const testFile = "../../../testdata/sample_climate.nc"

func TestOpenAndMetadata(t *testing.T) {
	f, err := Open(testFile)
	if err != nil {
		t.Fatalf("Open failed: %v", err)
	}
	defer f.Close()

	meta, err := f.Metadata()
	if err != nil {
		t.Fatalf("Metadata failed: %v", err)
	}

	// Check dimensions
	if len(meta.Dimensions) == 0 {
		t.Fatal("Expected dimensions, got none")
	}
	dimNames := make(map[string]uint64)
	for _, d := range meta.Dimensions {
		dimNames[d.Name] = d.Length
		t.Logf("Dimension: %s = %d", d.Name, d.Length)
	}
	if _, ok := dimNames["time"]; !ok {
		t.Error("Expected 'time' dimension")
	}
	if _, ok := dimNames["lat"]; !ok {
		t.Error("Expected 'lat' dimension")
	}
	if _, ok := dimNames["lon"]; !ok {
		t.Error("Expected 'lon' dimension")
	}

	// Check variables
	if len(meta.Variables) == 0 {
		t.Fatal("Expected variables, got none")
	}
	varNames := make(map[string]bool)
	for _, v := range meta.Variables {
		varNames[v.Name] = true
		t.Logf("Variable: %s (%s) dims=%v shape=%v", v.Name, v.Type, v.Dimensions, v.Shape)
	}
	if !varNames["temperature"] {
		t.Error("Expected 'temperature' variable")
	}
	if !varNames["precipitation"] {
		t.Error("Expected 'precipitation' variable")
	}

	// Check global attributes
	if len(meta.Attributes) == 0 {
		t.Fatal("Expected global attributes, got none")
	}
	for _, a := range meta.Attributes {
		t.Logf("Global attr: %s = %v", a.Name, a.Value)
	}
}

func TestReadSlice2D(t *testing.T) {
	f, err := Open(testFile)
	if err != nil {
		t.Fatalf("Open failed: %v", err)
	}
	defer f.Close()

	// Read a 2D slice of temperature at time=0
	result, err := f.ReadSlice2D("temperature", SliceRequest{
		DimIndices: map[string]int64{"time": 0},
	})
	if err != nil {
		t.Fatalf("ReadSlice2D failed: %v", err)
	}

	t.Logf("Slice: %dx%d, X=%s, Y=%s", result.Width, result.Height, result.DimX, result.DimY)
	t.Logf("Min=%.2f, Max=%.2f", result.Min, result.Max)
	t.Logf("Data length: %d (expected %d)", len(result.Data), result.Width*result.Height)

	if result.Width != 180 || result.Height != 90 {
		t.Errorf("Expected 180x90, got %dx%d", result.Width, result.Height)
	}
	if len(result.Data) != result.Width*result.Height {
		t.Errorf("Data length %d != %dx%d", len(result.Data), result.Width, result.Height)
	}
	if result.Min > result.Max {
		t.Error("Min > Max")
	}
}

const mostFile = "../../../testdata/MOST.00065.nc"

func TestMOSTMetadata(t *testing.T) {
	f, err := Open(mostFile)
	if err != nil {
		t.Fatalf("Open failed: %v", err)
	}
	defer f.Close()

	meta, err := f.Metadata()
	if err != nil {
		t.Fatalf("Metadata failed: %v", err)
	}

	t.Logf("Dimensions: %d", len(meta.Dimensions))
	for _, d := range meta.Dimensions {
		t.Logf("  %s = %d", d.Name, d.Length)
	}
	t.Logf("Variables: %d", len(meta.Variables))
	for _, v := range meta.Variables {
		t.Logf("  %s (%s) dims=%v shape=%v attrs=%d", v.Name, v.Type, v.Dimensions, v.Shape, len(v.Attributes))
		for _, a := range v.Attributes {
			t.Logf("    %s (%s) = %v", a.Name, a.Type, a.Value)
		}
	}
	t.Logf("Global attributes: %d", len(meta.Attributes))
	for _, a := range meta.Attributes {
		t.Logf("  %s (%s) = %v", a.Name, a.Type, a.Value)
	}
}

func TestMOSTSlice(t *testing.T) {
	f, err := Open(mostFile)
	if err != nil {
		t.Fatalf("Open failed: %v", err)
	}
	defer f.Close()

	// Read ts (surface_temperature): dims = time, lat, lon
	result, err := f.ReadSlice2D("ts", SliceRequest{
		DimIndices: map[string]int64{"time": 0},
	})
	if err != nil {
		t.Fatalf("ReadSlice2D(ts) failed: %v", err)
	}
	t.Logf("ts slice: %dx%d, X=%s Y=%s, min=%.2f max=%.2f, data_len=%d",
		result.Width, result.Height, result.DimX, result.DimY, result.Min, result.Max, len(result.Data))

	if result.Width != 128 || result.Height != 64 {
		t.Errorf("Expected 128x64, got %dx%d", result.Width, result.Height)
	}

	// Read ta (air_temperature): dims = time, lev, lat, lon — needs time AND lev fixed
	result, err = f.ReadSlice2D("ta", SliceRequest{
		DimIndices: map[string]int64{"time": 0, "lev": 0},
	})
	if err != nil {
		t.Fatalf("ReadSlice2D(ta) failed: %v", err)
	}
	t.Logf("ta slice: %dx%d, X=%s Y=%s, min=%.2f max=%.2f, data_len=%d",
		result.Width, result.Height, result.DimX, result.DimY, result.Min, result.Max, len(result.Data))
}

func TestMOSTStats(t *testing.T) {
	f, err := Open(mostFile)
	if err != nil {
		t.Fatalf("Open failed: %v", err)
	}
	defer f.Close()

	stats, err := f.ComputeStats("ts")
	if err != nil {
		t.Fatalf("ComputeStats(ts) failed: %v", err)
	}
	t.Logf("ts stats: min=%.2f max=%.2f mean=%.2f stddev=%.2f count=%d",
		stats.Min, stats.Max, stats.Mean, stats.StdDev, stats.Count)
}

const elevationFile = "../../../testdata/elevation.nc"

func TestElevationMetadata(t *testing.T) {
	f, err := Open(elevationFile)
	if err != nil {
		t.Fatalf("Open failed: %v", err)
	}
	defer f.Close()

	meta, err := f.Metadata()
	if err != nil {
		t.Fatalf("Metadata failed: %v", err)
	}

	t.Logf("Dimensions: %d", len(meta.Dimensions))
	for _, d := range meta.Dimensions {
		t.Logf("  %s = %d", d.Name, d.Length)
	}
	t.Logf("Variables: %d", len(meta.Variables))
	for _, v := range meta.Variables {
		t.Logf("  %s (%s) dims=%v shape=%v", v.Name, v.Type, v.Dimensions, v.Shape)
	}
}

func TestElevationSlice(t *testing.T) {
	f, err := Open(elevationFile)
	if err != nil {
		t.Fatalf("Open failed: %v", err)
	}
	defer f.Close()

	meta, err := f.Metadata()
	if err != nil {
		t.Fatalf("Metadata failed: %v", err)
	}

	// Find the first 2D+ variable
	for _, v := range meta.Variables {
		if len(v.Dimensions) >= 2 {
			t.Logf("Slicing variable: %s", v.Name)
			result, err := f.ReadSlice2D(v.Name, SliceRequest{DimIndices: make(map[string]int64)})
			if err != nil {
				t.Fatalf("ReadSlice2D(%s) failed: %v", v.Name, err)
			}
			t.Logf("Slice: %dx%d, X=%s Y=%s, min=%.2f max=%.2f, data points=%d",
				result.Width, result.Height, result.DimX, result.DimY, result.Min, result.Max, len(result.Data))
			break
		}
	}
}

func TestComputeStats(t *testing.T) {
	f, err := Open(testFile)
	if err != nil {
		t.Fatalf("Open failed: %v", err)
	}
	defer f.Close()

	stats, err := f.ComputeStats("temperature")
	if err != nil {
		t.Fatalf("ComputeStats failed: %v", err)
	}

	t.Logf("Stats: min=%.2f max=%.2f mean=%.2f stddev=%.2f count=%d",
		stats.Min, stats.Max, stats.Mean, stats.StdDev, stats.Count)

	// Temperature should be roughly 240-310 K
	if stats.Min < 200 || stats.Max > 350 {
		t.Errorf("Temperature range looks wrong: %.2f - %.2f", stats.Min, stats.Max)
	}
	if stats.Count == 0 {
		t.Error("Expected non-zero count")
	}
}
