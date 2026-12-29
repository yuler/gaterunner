//go:build !prod

// Package web embeds the built website in production builds (-tags prod).
// 开发构建不内嵌，网页由 Bun dev server 提供。
package web

import "io/fs"

// FS returns nil in development builds.
func FS() fs.FS { return nil }
