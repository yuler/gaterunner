package server

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"
	"testing/fstest"

	"gaterunner/api/internal/db"
	"gaterunner/api/internal/token"
)

func newServer(t *testing.T, static fstest.MapFS) http.Handler {
	t.Helper()
	d, err := db.Open(context.Background(), filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { d.Close() })
	s, err := token.NewSigner([]byte("0123456789abcdef"))
	if err != nil {
		t.Fatal(err)
	}
	cfg := Config{DB: d, Signer: s}
	if static != nil {
		cfg.Static = static
	}
	return New(cfg)
}

func do(h http.Handler, method, target string) *httptest.ResponseRecorder {
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(method, target, nil))
	return rec
}

func TestHealthUsesWAL(t *testing.T) {
	rec := do(newServer(t, nil), "GET", "/api/health")
	if rec.Code != http.StatusOK {
		t.Fatalf("status %d: %s", rec.Code, rec.Body)
	}
	var body struct {
		OK      bool   `json:"ok"`
		Journal string `json:"journal"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if !body.OK || body.Journal != "wal" {
		t.Fatalf("body %+v", body)
	}
	if rec.Header().Get("X-Content-Type-Options") != "nosniff" {
		t.Fatal("missing security header")
	}
}

func TestStubsAndRouting(t *testing.T) {
	h := newServer(t, nil)
	cases := []struct {
		method, path string
		want         int
	}{
		{"POST", "/api/run", http.StatusNotImplemented},
		{"GET", "/api/board", http.StatusNotImplemented},
		{"POST", "/api/board", http.StatusNotImplemented},
		{"POST", "/api/count", http.StatusNotImplemented},
		{"GET", "/api/nope", http.StatusNotFound},
		{"POST", "/api/health", http.StatusNotFound}, // 方法不对时由 /api/ 兜底返回 JSON 404
		{"GET", "/", http.StatusNotFound}, // 开发构建不内嵌网页
	}
	for _, c := range cases {
		if rec := do(h, c.method, c.path); rec.Code != c.want {
			t.Errorf("%s %s: got %d, want %d", c.method, c.path, rec.Code, c.want)
		}
	}
}

func TestStaticCacheHeaders(t *testing.T) {
	h := newServer(t, fstest.MapFS{
		"index.html":           {Data: []byte("<!doctype html><title>x</title>")},
		"assets/index-abc.js":  {Data: []byte("console.log(1)")},
		"manifest.webmanifest": {Data: []byte("{}")},
	})
	cases := []struct {
		path, cache, ctype string
	}{
		{"/", "no-cache", "text/html; charset=utf-8"},
		{"/assets/index-abc.js", "public, max-age=31536000, immutable", "text/javascript; charset=utf-8"},
		{"/manifest.webmanifest", "no-cache", "application/manifest+json"},
	}
	for _, c := range cases {
		rec := do(h, "GET", c.path)
		if rec.Code != http.StatusOK {
			t.Fatalf("%s: status %d", c.path, rec.Code)
		}
		if got := rec.Header().Get("Cache-Control"); got != c.cache {
			t.Errorf("%s: Cache-Control %q, want %q", c.path, got, c.cache)
		}
		if got := rec.Header().Get("Content-Type"); got != c.ctype {
			t.Errorf("%s: Content-Type %q, want %q", c.path, got, c.ctype)
		}
	}
}

func TestMigrationsIdempotent(t *testing.T) {
	p := filepath.Join(t.TempDir(), "m.db")
	for i := 0; i < 2; i++ {
		d, err := db.Open(context.Background(), p)
		if err != nil {
			t.Fatalf("open %d: %v", i, err)
		}
		var v int
		if err := d.QueryRow("PRAGMA user_version").Scan(&v); err != nil || v != 1 {
			t.Fatalf("user_version %d, err %v", v, err)
		}
		d.Close()
	}
}
