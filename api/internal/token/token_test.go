package token

import (
	"errors"
	"strings"
	"testing"
	"time"
)

func signer(t *testing.T, key string) *Signer {
	t.Helper()
	s, err := NewSigner([]byte(key))
	if err != nil {
		t.Fatal(err)
	}
	s.Now = func() time.Time { return time.UnixMilli(1_800_000_000_000) }
	return s
}

func TestRoundTrip(t *testing.T) {
	s := signer(t, "0123456789abcdef")
	tok, run, err := s.Issue("g4")
	if err != nil {
		t.Fatal(err)
	}
	got, err := s.Verify(tok)
	if err != nil {
		t.Fatal(err)
	}
	if got != run {
		t.Fatalf("got %+v, want %+v", got, run)
	}
	if len(run.Nonce) != 32 {
		t.Fatalf("nonce length %d", len(run.Nonce))
	}
}

func TestShortKey(t *testing.T) {
	if _, err := NewSigner([]byte("short")); err == nil {
		t.Fatal("want error for short key")
	}
}

func TestUnknownMode(t *testing.T) {
	if _, _, err := signer(t, "0123456789abcdef").Issue("hack"); !errors.Is(err, ErrMode) {
		t.Fatalf("got %v", err)
	}
}

func TestTamper(t *testing.T) {
	s := signer(t, "0123456789abcdef")
	tok, _, _ := s.Issue("kid")
	p, sig, _ := strings.Cut(tok, ".")

	// 改开局时间：签名不匹配。
	payload, _ := dec(p)
	forged := strings.Replace(payload, "1800000000000", "1700000000000", 1)
	if _, err := s.Verify(enc(forged) + "." + sig); !errors.Is(err, ErrSignature) {
		t.Fatalf("forged payload: got %v", err)
	}
	// 别的密钥签的令牌。
	other := signer(t, "fedcba9876543210")
	if _, err := other.Verify(tok); !errors.Is(err, ErrSignature) {
		t.Fatalf("other key: got %v", err)
	}
	for _, bad := range []string{"", "abc", "!!!.!!!", p + ".", "." + sig} {
		if _, err := s.Verify(bad); err == nil {
			t.Fatalf("%q: want error", bad)
		}
	}
}

func TestPlausible(t *testing.T) {
	start := time.UnixMilli(1_800_000_000_000)
	run := Run{Start: start, Mode: "g4"}
	lim := Limits{MinDuration: 5 * time.Second, MaxDuration: time.Hour, MaxRate: 20}
	cases := []struct {
		name  string
		after time.Duration
		score int
		want  error
	}{
		{"ok", 60 * time.Second, 1000, nil},
		{"at limit", 60 * time.Second, 1200, nil},
		{"too fast", 60 * time.Second, 1201, ErrImplausible},
		{"negative", 60 * time.Second, -1, ErrImplausible},
		{"too short", 2 * time.Second, 10, ErrTooShort},
		{"expired", 2 * time.Hour, 10, ErrExpired},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			if err := Plausible(run, c.score, start.Add(c.after), lim); !errors.Is(err, c.want) {
				t.Fatalf("got %v, want %v", err, c.want)
			}
		})
	}
}
