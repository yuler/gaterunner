// Command gaterunner serves the Cloud Gate Runner API and, in production builds, the website.
package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"gaterunner/api/internal/db"
	"gaterunner/api/internal/server"
	"gaterunner/api/internal/token"
	"gaterunner/api/internal/web"
)

func env(key, def string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return def
}

func main() {
	log := slog.New(slog.NewTextHandler(os.Stderr, nil))
	if err := run(log); err != nil {
		log.Error("fatal", "err", err)
		os.Exit(1)
	}
}

func run(log *slog.Logger) error {
	addr := env("API_ADDR", "127.0.0.1:8080")
	dbPath := env("DB_PATH", "data/gaterunner.db")

	// 密钥必须显式配置；开发时由 mise.toml [env] 提供。
	signer, err := token.NewSigner([]byte(os.Getenv("BOARD_SECRET")))
	if err != nil {
		return errors.New("BOARD_SECRET must be set (at least 16 bytes)")
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	database, err := db.Open(ctx, dbPath)
	if err != nil {
		return err
	}
	defer database.Close()

	static := web.FS()
	srv := &http.Server{
		Addr:              addr,
		Handler:           server.New(server.Config{DB: database, Signer: signer, Static: static, Log: log}),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      15 * time.Second,
		IdleTimeout:       60 * time.Second,
		MaxHeaderBytes:    16 << 10,
	}

	errc := make(chan error, 1)
	go func() {
		log.Info("listening", "addr", "http://"+addr, "db", dbPath, "website", static != nil)
		errc <- srv.ListenAndServe()
	}()

	select {
	case err := <-errc:
		if !errors.Is(err, http.ErrServerClosed) {
			return err
		}
	case <-ctx.Done():
		log.Info("shutting down")
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		return srv.Shutdown(shutdownCtx)
	}
	return nil
}
