// Package server wires HTTP routes: /api/* and (in production builds) the embedded website.
package server

import (
	"context"
	"database/sql"
	"encoding/json"
	"io/fs"
	"log/slog"
	"net/http"
	"path"
	"strings"
	"time"

	"gaterunner/api/internal/db"
	"gaterunner/api/internal/token"
)

// Config 是服务依赖。Static 为 nil 时不托管网页（开发时由 Bun dev server 提供）。
type Config struct {
	DB     *sql.DB
	Signer *token.Signer
	Static fs.FS
	Log    *slog.Logger
}

type server struct {
	Config
}

// New 返回完整的 HTTP handler。
func New(cfg Config) http.Handler {
	if cfg.Log == nil {
		cfg.Log = slog.Default()
	}
	s := &server{cfg}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", s.health)
	// 以下接口在玩法阶段实现，先固定路由和方法。
	mux.HandleFunc("POST /api/run", notImplemented)
	mux.HandleFunc("GET /api/board", notImplemented)
	mux.HandleFunc("POST /api/board", notImplemented)
	mux.HandleFunc("POST /api/count", notImplemented)
	mux.HandleFunc("/api/", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "not found"})
	})
	mux.Handle("/", s.static())
	return securityHeaders(mux)
}

func (s *server) health(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
	defer cancel()
	mode, err := db.JournalMode(ctx, s.DB)
	if err != nil {
		s.Log.Error("health: db", "err", err)
		writeJSON(w, http.StatusServiceUnavailable, map[string]any{"ok": false, "db": "unavailable"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "db": "ok", "journal": mode})
}

func notImplemented(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusNotImplemented, map[string]string{"error": "not implemented"})
}

// static 托管内嵌网页：带哈希的 /assets/* 长期缓存，其它文件每次协商。
func (s *server) static() http.Handler {
	if s.Static == nil {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			http.Error(w, "website not embedded: run `mise run website:dev` for development, or build with `mise run build`", http.StatusNotFound)
		})
	}
	files := http.FileServerFS(s.Static)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		p := path.Clean(r.URL.Path)
		switch {
		case strings.HasPrefix(p, "/assets/"):
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		case p == "/manifest.webmanifest":
			w.Header().Set("Content-Type", "application/manifest+json")
			w.Header().Set("Cache-Control", "no-cache")
		default:
			w.Header().Set("Cache-Control", "no-cache")
		}
		files.ServeHTTP(w, r)
	})
}

func securityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("Cross-Origin-Opener-Policy", "same-origin")
		next.ServeHTTP(w, r)
	})
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}
