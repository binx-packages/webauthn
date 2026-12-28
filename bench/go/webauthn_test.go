// The same work as webauthn_bench.bx, with go-webauthn: go test -bench .
package webauthnbench

import (
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"os"
	"strings"
	"testing"

	"github.com/go-webauthn/webauthn/protocol"
	"github.com/go-webauthn/webauthn/webauthn"
)

type user struct{ creds []webauthn.Credential }

func (u user) WebAuthnID() []byte                         { return []byte("012") }
func (u user) WebAuthnName() string                       { return "a" }
func (u user) WebAuthnDisplayName() string                { return "a" }
func (u user) WebAuthnCredentials() []webauthn.Credential { return u.creds }

func text(h string) string {
	b, _ := hex.DecodeString(h)
	return base64.RawURLEncoding.EncodeToString(b)
}

func example(name string) []string {
	b, err := os.ReadFile("../../tests/data/spec.txt")
	if err != nil {
		panic(err)
	}
	for _, l := range strings.Split(string(b), "\n") {
		if strings.HasPrefix(l, "case "+name+"|") {
			return strings.Split(l, "|")
		}
	}
	panic(name)
}

func site() *webauthn.WebAuthn {
	w, err := webauthn.New(&webauthn.Config{RPID: "example.org", RPDisplayName: "Example", RPOrigins: []string{"https://example.org"}})
	if err != nil {
		panic(err)
	}
	return w
}

func register(b *testing.B, name string, n int) *webauthn.Credential {
	p, w := example(name), site()
	id := text(p[8])
	answer := []byte(fmt.Sprintf(`{"id":%q,"rawId":%q,"type":"public-key","response":{"clientDataJSON":%q,"attestationObject":%q}}`, id, id, text(p[2]), text(p[3])))
	s := webauthn.SessionData{Challenge: text(p[1]), UserID: []byte("012"), CredParams: webauthn.CredentialParametersDefault()}
	var c *webauthn.Credential
	for i := 0; i < n; i++ {
		a, err := protocol.ParseCredentialCreationResponseBytes(answer)
		if err != nil {
			b.Fatal(err)
		}
		if c, err = w.CreateCredential(user{}, s, a); err != nil {
			b.Fatal(err)
		}
	}
	return c
}

func BenchmarkRegisterNone100(b *testing.B) {
	for i := 0; i < b.N; i++ {
		register(b, "none-es256", 100)
	}
}

func BenchmarkRegisterPacked100(b *testing.B) {
	for i := 0; i < b.N; i++ {
		register(b, "packed-es256", 100)
	}
}

func signIn(b *testing.B, name string) {
	p, w := example(name), site()
	c := register(b, name, 1)
	id := text(p[8])
	answer := []byte(fmt.Sprintf(`{"id":%q,"rawId":%q,"type":"public-key","response":{"clientDataJSON":%q,"authenticatorData":%q,"signature":%q}}`, id, id, text(p[5]), text(p[6]), text(p[7])))
	s := webauthn.SessionData{Challenge: text(p[4]), UserID: []byte("012"), AllowedCredentialIDs: [][]byte{c.ID}}
	u := user{[]webauthn.Credential{*c}}
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		for k := 0; k < 100; k++ {
			a, err := protocol.ParseCredentialRequestResponseBytes(answer)
			if err != nil {
				b.Fatal(err)
			}
			if _, err = w.ValidateLogin(u, s, a); err != nil {
				b.Fatal(err)
			}
		}
	}
}

func BenchmarkSignInES256100(b *testing.B)   { signIn(b, "none-es256") }
func BenchmarkSignInRS256100(b *testing.B)   { signIn(b, "packed-rs256") }
func BenchmarkSignInEd25519100(b *testing.B) { signIn(b, "packed-eddsa") }

func BenchmarkBeginSignIn1000(b *testing.B) {
	w := site()
	u := user{[]webauthn.Credential{{ID: []byte{1, 2, 3, 4, 5, 6, 7, 8}}}}
	for i := 0; i < b.N; i++ {
		for k := 0; k < 1000; k++ {
			o, _, err := w.BeginLogin(u)
			if err != nil {
				b.Fatal(err)
			}
			if _, err = json.Marshal(o.Response); err != nil {
				b.Fatal(err)
			}
		}
	}
}
