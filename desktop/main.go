// Spotifier for Windows: one .exe that serves the app on http://127.0.0.1:5173 (the same
// address you already added to your Spotify app as a Redirect URI) and opens it in its own
// app window using Microsoft Edge or Chrome. Edge/Chrome are used because they include the
// copy protection (Widevine) Spotify needs to play music inside the app.
package main

import (
	"embed"
	"io/fs"
	"mime"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"
)

//go:embed all:web
var web embed.FS

const addr = "127.0.0.1:5173"
const url = "http://" + addr + "/"

func main() {
	// Windows sometimes maps .js to the wrong type in the registry, which breaks the app
	for ext, t := range map[string]string{".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".wasm": "application/wasm", ".json": "application/json", ".webmanifest": "application/manifest+json"} {
		mime.AddExtensionType(ext, t)
	}
	install()
	ln, err := net.Listen("tcp", addr)
	if err != nil { // already running: just open another window
		openWindow(false)
		return
	}
	root, _ := fs.Sub(web, "web")
	files := http.FileServer(http.FS(root))
	go http.Serve(ln, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		p := strings.TrimPrefix(r.URL.Path, "/")
		if _, err := fs.Stat(root, p); p != "" && err != nil { // app routes fall back to the app
			r.URL.Path = "/"
		}
		w.Header().Set("Cache-Control", "no-cache")
		files.ServeHTTP(w, r)
	}))
	time.Sleep(150 * time.Millisecond)
	if os.Getenv("SPOTIFIER_SERVE_ONLY") != "" || !openWindow(true) {
		select {} // opened in the default browser; keep serving
	}
}

// openWindow opens Spotifier in an app window and (if wait) returns once it's closed.
func openWindow(wait bool) bool {
	dir, _ := os.UserConfigDir()
	profile := filepath.Join(dir, "Spotifier", "window")
	args := []string{"--app=" + url, "--user-data-dir=" + profile, "--no-first-run", "--no-default-browser-check",
		"--autoplay-policy=no-user-gesture-required", "--window-size=1360,860", "--disable-features=msEdgeSidebarV2,msHubApps,msUndersideButton,Translate",
		"--hide-crash-restore-bubble", "--disable-sync"}
	for _, b := range browsers() {
		if _, err := os.Stat(b); err != nil {
			continue
		}
		cmd := exec.Command(b, args...)
		hide(cmd)
		if cmd.Start() == nil {
			if wait {
				cmd.Wait()
			}
			return true
		}
	}
	// no Edge or Chrome: use the default browser
	switch runtime.GOOS {
	case "windows":
		exec.Command("rundll32", "url.dll,FileProtocolHandler", url).Start()
	case "darwin":
		exec.Command("open", url).Start()
	default:
		exec.Command("xdg-open", url).Start()
	}
	return false
}

func browsers() []string {
	if runtime.GOOS != "windows" {
		return []string{"/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/microsoft-edge", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"}
	}
	var out []string
	for _, env := range []string{"ProgramFiles(x86)", "ProgramFiles", "LocalAppData"} {
		base := os.Getenv(env)
		if base == "" {
			continue
		}
		out = append(out,
			filepath.Join(base, `Microsoft\Edge\Application\msedge.exe`),
			filepath.Join(base, `Google\Chrome\Application\chrome.exe`),
			filepath.Join(base, `BraveSoftware\Brave-Browser\Application\brave.exe`))
	}
	return out
}
