package api

import (
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/nabu/server/internal/netcdf"
)

// Simple in-memory file registry. Files are stored on disk in uploads/.
var (
	filesMu sync.RWMutex
	files   = make(map[string]*FileInfo)
)

type FileInfo struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Size int64  `json:"size"`
	Path string `json:"-"` // disk path, not exposed
}

func FileRoutes(r chi.Router) {
	r.Post("/upload", handleUpload)
	r.Get("/", handleListFiles)
	r.Get("/{fileID}/metadata", handleMetadata)
	r.Get("/{fileID}/variables/{varName}/slice", handleSlice)
	r.Get("/{fileID}/variables/{varName}/stats", handleStats)
	r.Get("/{fileID}/variables/{varName}/histogram", handleHistogram)
	r.Get("/{fileID}/variables/{varName}/line", handleLine)
}

func handleUpload(w http.ResponseWriter, r *http.Request) {
	// Limit upload size to 2GB
	r.Body = http.MaxBytesReader(w, r.Body, 2<<30)

	file, header, err := r.FormFile("file")
	if err != nil {
		http.Error(w, "Failed to read upload: "+err.Error(), http.StatusBadRequest)
		return
	}
	defer file.Close()

	// Validate extension
	ext := filepath.Ext(header.Filename)
	if ext != ".nc" && ext != ".nc4" && ext != ".netcdf" {
		http.Error(w, "Only NetCDF files (.nc, .nc4) are supported", http.StatusBadRequest)
		return
	}

	// Create uploads directory
	uploadDir := "uploads"
	if err := os.MkdirAll(uploadDir, 0755); err != nil {
		http.Error(w, "Server error", http.StatusInternalServerError)
		return
	}

	// Generate a simple ID and save
	id := generateID()
	diskPath := filepath.Join(uploadDir, id+ext)

	dst, err := os.Create(diskPath)
	if err != nil {
		http.Error(w, "Server error", http.StatusInternalServerError)
		return
	}
	defer dst.Close()

	written, err := io.Copy(dst, file)
	if err != nil {
		http.Error(w, "Failed to save file", http.StatusInternalServerError)
		return
	}

	info := &FileInfo{
		ID:   id,
		Name: header.Filename,
		Size: written,
		Path: diskPath,
	}

	filesMu.Lock()
	files[id] = info
	filesMu.Unlock()

	log.Printf("Uploaded file: %s (%d bytes) -> %s", header.Filename, written, id)

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(info)
}

func handleListFiles(w http.ResponseWriter, r *http.Request) {
	filesMu.RLock()
	defer filesMu.RUnlock()

	list := make([]*FileInfo, 0, len(files))
	for _, f := range files {
		list = append(list, f)
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(list)
}

func handleMetadata(w http.ResponseWriter, r *http.Request) {
	fileID := chi.URLParam(r, "fileID")
	info := getFile(fileID)
	if info == nil {
		http.Error(w, "File not found", http.StatusNotFound)
		return
	}

	ncFile, err := netcdf.Open(info.Path)
	if err != nil {
		http.Error(w, "Failed to read NetCDF file: "+err.Error(), http.StatusInternalServerError)
		return
	}
	defer ncFile.Close()

	meta, err := ncFile.Metadata()
	if err != nil {
		http.Error(w, "Failed to parse metadata: "+err.Error(), http.StatusInternalServerError)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(map[string]any{
		"fileId":   info.ID,
		"fileName": info.Name,
		"metadata": meta,
	}); err != nil {
		log.Printf("Failed to encode metadata JSON: %v", err)
	}
}

func handleSlice(w http.ResponseWriter, r *http.Request) {
	fileID := chi.URLParam(r, "fileID")
	varName := chi.URLParam(r, "varName")
	info := getFile(fileID)
	if info == nil {
		http.Error(w, "File not found", http.StatusNotFound)
		return
	}

	ncFile, err := netcdf.Open(info.Path)
	if err != nil {
		http.Error(w, "Failed to read NetCDF file: "+err.Error(), http.StatusInternalServerError)
		return
	}
	defer ncFile.Close()

	// Parse dimension indices from query params.
	// Format: ?dims=time:0,level:3  (dimension:index pairs for fixed dims)
	req := netcdf.SliceRequest{
		DimIndices: make(map[string]int64),
		MaxWidth:   1200,
		MaxHeight:  1200,
	}
	if dimsParam := r.URL.Query().Get("dims"); dimsParam != "" {
		for _, pair := range strings.Split(dimsParam, ",") {
			parts := strings.SplitN(pair, ":", 2)
			if len(parts) == 2 {
				idx, err := strconv.ParseInt(parts[1], 10, 64)
				if err == nil {
					req.DimIndices[parts[0]] = idx
				}
			}
		}
	}
	if w := r.URL.Query().Get("maxWidth"); w != "" {
		if n, err := strconv.Atoi(w); err == nil && n > 0 {
			req.MaxWidth = n
		}
	}
	if h := r.URL.Query().Get("maxHeight"); h != "" {
		if n, err := strconv.Atoi(h); err == nil && n > 0 {
			req.MaxHeight = n
		}
	}

	result, err := ncFile.ReadSlice2D(varName, req)
	if err != nil {
		http.Error(w, "Failed to read slice: "+err.Error(), http.StatusInternalServerError)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(result)
}

func handleStats(w http.ResponseWriter, r *http.Request) {
	fileID := chi.URLParam(r, "fileID")
	varName := chi.URLParam(r, "varName")
	info := getFile(fileID)
	if info == nil {
		http.Error(w, "File not found", http.StatusNotFound)
		return
	}

	ncFile, err := netcdf.Open(info.Path)
	if err != nil {
		http.Error(w, "Failed to read NetCDF file: "+err.Error(), http.StatusInternalServerError)
		return
	}
	defer ncFile.Close()

	stats, err := ncFile.ComputeStats(varName)
	if err != nil {
		http.Error(w, "Failed to compute stats: "+err.Error(), http.StatusInternalServerError)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(stats)
}

func handleHistogram(w http.ResponseWriter, r *http.Request) {
	fileID := chi.URLParam(r, "fileID")
	varName := chi.URLParam(r, "varName")
	info := getFile(fileID)
	if info == nil {
		http.Error(w, "File not found", http.StatusNotFound)
		return
	}

	ncFile, err := netcdf.Open(info.Path)
	if err != nil {
		http.Error(w, "Failed to read NetCDF file: "+err.Error(), http.StatusInternalServerError)
		return
	}
	defer ncFile.Close()

	numBins := 50
	if b := r.URL.Query().Get("bins"); b != "" {
		if n, err := strconv.Atoi(b); err == nil && n > 0 && n <= 500 {
			numBins = n
		}
	}

	hist, err := ncFile.ComputeHistogram(varName, numBins)
	if err != nil {
		http.Error(w, "Failed to compute histogram: "+err.Error(), http.StatusInternalServerError)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(hist)
}

func handleLine(w http.ResponseWriter, r *http.Request) {
	fileID := chi.URLParam(r, "fileID")
	varName := chi.URLParam(r, "varName")
	info := getFile(fileID)
	if info == nil {
		http.Error(w, "File not found", http.StatusNotFound)
		return
	}

	ncFile, err := netcdf.Open(info.Path)
	if err != nil {
		http.Error(w, "Failed to read NetCDF file: "+err.Error(), http.StatusInternalServerError)
		return
	}
	defer ncFile.Close()

	// Parse dimension indices: ?dims=time:0,lat:45
	// The dimension NOT specified becomes the line axis.
	dimIndices := make(map[string]int64)
	if dimsParam := r.URL.Query().Get("dims"); dimsParam != "" {
		for _, pair := range strings.Split(dimsParam, ",") {
			parts := strings.SplitN(pair, ":", 2)
			if len(parts) == 2 {
				idx, err := strconv.ParseInt(parts[1], 10, 64)
				if err == nil {
					dimIndices[parts[0]] = idx
				}
			}
		}
	}

	result, err := ncFile.ReadLine1D(varName, dimIndices)
	if err != nil {
		http.Error(w, "Failed to read line: "+err.Error(), http.StatusInternalServerError)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(result)
}

func getFile(id string) *FileInfo {
	filesMu.RLock()
	defer filesMu.RUnlock()
	return files[id]
}

func generateID() string {
	return fmt.Sprintf("%d", time.Now().UnixNano())
}
