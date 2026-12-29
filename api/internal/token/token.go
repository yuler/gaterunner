// Package token issues and verifies HMAC-signed run tokens for the leaderboard.
//
// 开局时服务端签发令牌（开局时间 + 模式 + 随机数），交卷时客户端带回。
// 密钥只在服务端，客户端无法伪造开局时间，服务端据此做时长与分数的合理性检查。
package token

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"strconv"
	"strings"
	"time"
)

const version = "v1"

var (
	ErrMalformed   = errors.New("token: malformed")
	ErrSignature   = errors.New("token: bad signature")
	ErrMode        = errors.New("token: unknown mode")
	ErrTooShort    = errors.New("token: run too short")
	ErrExpired     = errors.New("token: run expired")
	ErrImplausible = errors.New("token: score implausible")
)

// Modes 是合法的游戏模式：kid（幼儿启蒙）、g4（四年级闯关）。
var Modes = map[string]bool{"kid": true, "g4": true}

// Run 是令牌里携带的开局信息。
type Run struct {
	Start time.Time
	Mode  string
	Nonce string
}

// Signer 用 HMAC-SHA256 签发和校验令牌。
type Signer struct {
	key []byte
	Now func() time.Time
}

// NewSigner 创建签名器。key 至少 16 字节。
func NewSigner(key []byte) (*Signer, error) {
	if len(key) < 16 {
		return nil, errors.New("token: key must be at least 16 bytes")
	}
	return &Signer{key: append([]byte(nil), key...), Now: time.Now}, nil
}

// Issue 签发一个新令牌。
func (s *Signer) Issue(mode string) (string, Run, error) {
	if !Modes[mode] {
		return "", Run{}, ErrMode
	}
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		return "", Run{}, err
	}
	run := Run{Start: s.Now().UTC().Truncate(time.Millisecond), Mode: mode, Nonce: hex.EncodeToString(b[:])}
	payload := strings.Join([]string{version, strconv.FormatInt(run.Start.UnixMilli(), 10), run.Mode, run.Nonce}, "|")
	return enc(payload) + "." + enc(string(s.mac(payload))), run, nil
}

// Verify 校验签名并解析令牌。
func (s *Signer) Verify(tok string) (Run, error) {
	p, sig, ok := strings.Cut(tok, ".")
	if !ok {
		return Run{}, ErrMalformed
	}
	payload, err := dec(p)
	if err != nil {
		return Run{}, ErrMalformed
	}
	got, err := dec(sig)
	if err != nil {
		return Run{}, ErrMalformed
	}
	if !hmac.Equal([]byte(got), s.mac(payload)) {
		return Run{}, ErrSignature
	}
	parts := strings.Split(payload, "|")
	if len(parts) != 4 || parts[0] != version {
		return Run{}, ErrMalformed
	}
	ms, err := strconv.ParseInt(parts[1], 10, 64)
	if err != nil {
		return Run{}, ErrMalformed
	}
	if !Modes[parts[2]] {
		return Run{}, ErrMode
	}
	return Run{Start: time.UnixMilli(ms).UTC(), Mode: parts[2], Nonce: parts[3]}, nil
}

func (s *Signer) mac(payload string) []byte {
	h := hmac.New(sha256.New, s.key)
	h.Write([]byte(payload))
	return h.Sum(nil)
}

// Limits 是交卷时的合理性约束。
type Limits struct {
	MinDuration time.Duration
	MaxDuration time.Duration
	// MaxRate 是每秒最多能得的分（按全程最快速度 + 最高倍率估算）。
	MaxRate float64
}

// DefaultLimits 是骨架阶段的默认值，玩法定型后按实际计分规则调整。
var DefaultLimits = Limits{MinDuration: 5 * time.Second, MaxDuration: 30 * time.Minute, MaxRate: 20}

// Plausible 检查从开局到 now 的时长和分数是否合理。
func Plausible(run Run, score int, now time.Time, lim Limits) error {
	d := now.Sub(run.Start)
	if d < lim.MinDuration {
		return ErrTooShort
	}
	if d > lim.MaxDuration {
		return ErrExpired
	}
	if score < 0 || float64(score) > d.Seconds()*lim.MaxRate {
		return ErrImplausible
	}
	return nil
}

func enc(s string) string { return base64.RawURLEncoding.EncodeToString([]byte(s)) }

func dec(s string) (string, error) {
	b, err := base64.RawURLEncoding.DecodeString(s)
	return string(b), err
}
