// Spotifier for Windows: one .exe that serves the app on http://127.0.0.1:5173 (the same
// address you already added to your Spotify app as a Redirect URI) and opens it in its own
// app window using Microsoft Edge or Chrome. Edge/Chrome are used because they include the
// copy protection (Widevine) Spotify needs to play music inside the app.
package main

import (
	"embed"
	"io"
	"io/fs"
	"mime"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"sync/atomic"
	"time"
)

//go:embed all:web
var web embed.FS

// 5173 first: it's the Redirect URI you added to your Spotify app. If Windows has that
// port reserved (Hyper-V, WSL and Docker often reserve ranges), backup ports are tried.
var ports = []string{"5173", "8888", "43117", "51730"}
var url = "http://127.0.0.1:5173/"
var lastPing atomic.Int64

func main() {
	// Windows sometimes maps .js to the wrong type in the registry, which breaks the app
	for ext, t := range map[string]string{".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".wasm": "application/wasm", ".json": "application/json", ".webmanifest": "application/manifest+json"} {
		mime.AddExtensionType(ext, t)
	}
	install()
	logf("starting")
	var ln net.Listener
	for _, p := range ports {
		url = "http://127.0.0.1:" + p + "/"
		l, err := net.Listen("tcp", "127.0.0.1:"+p)
		if err == nil {
			ln = l
			break
		}
		logf("port " + p + ": " + err.Error())
		if isSpotifier(p) { // already running: just open another window
			openWindow(false)
			return
		}
	}
	if ln == nil {
		fail("Spotifier couldn't start its local server (Windows blocked every port it tried). Restarting your PC usually fixes this.")
		return
	}
	logf("serving " + url)
	root, _ := fs.Sub(web, "web")
	files := http.FileServer(http.FS(root))
	go http.Serve(ln, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/__alive" { // the open app window checks in every few seconds
			lastPing.Store(time.Now().Unix())
			w.WriteHeader(204)
			return
		}
		if strings.HasPrefix(r.URL.Path, "/__deezer/") {
			deezer(w, r)
			return
		}
		if r.URL.Path == "/__spotifier" {
			w.Write([]byte("spotifier"))
			return
		}
		p := strings.TrimPrefix(r.URL.Path, "/")
		if _, err := fs.Stat(root, p); p != "" && err != nil { // app routes fall back to the app
			r.URL.Path = "/"
		}
		w.Header().Set("Cache-Control", "no-cache")
		files.ServeHTTP(w, r)
	}))
	time.Sleep(150 * time.Millisecond)
	lastPing.Store(time.Now().Unix())
	if os.Getenv("SPOTIFIER_SERVE_ONLY") != "" || !openWindow(true) {
		select {} // opened in the default browser; keep serving
	}
	// The window's process may hand off to an Edge that's already running and exit at once,
	// so only quit once no Spotifier window has checked in for a while.
	for time.Now().Unix()-lastPing.Load() < 150 { // minimized windows may only check in once a minute
		time.Sleep(5 * time.Second)
	}
	logf("window closed, exiting")
}

// deezer passes song-radio lookups (similar artists) to Deezer's public API, which
// doesn't allow web pages to call it directly. Only these two read-only lookups are allowed.
var deezerPath = regexp.MustCompile(`^(search/artist|artist/[0-9]+/related)$`)
var deezerClient = &http.Client{Timeout: 6 * time.Second}

func deezer(w http.ResponseWriter, r *http.Request) {
	p := strings.TrimPrefix(r.URL.Path, "/__deezer/")
	if !deezerPath.MatchString(p) {
		http.NotFound(w, r)
		return
	}
	resp, err := deezerClient.Get("https://api.deezer.com/" + p + "?" + r.URL.RawQuery)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadGateway)
		return
	}
	defer resp.Body.Close()
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(resp.StatusCode)
	io.Copy(w, io.LimitReader(resp.Body, 1<<20))
}

func isSpotifier(port string) bool {
	c := http.Client{Timeout: 800 * time.Millisecond}
	r, err := c.Get("http://127.0.0.1:" + port + "/__spotifier")
	if err != nil {
		return false
	}
	defer r.Body.Close()
	b := make([]byte, 9)
	n, _ := r.Body.Read(b)
	return string(b[:n]) == "spotifier"
}

// logf writes to %AppData%\Spotifier\spotifier.log so problems can be traced.
func logf(msg string) {
	dir, _ := os.UserConfigDir()
	os.MkdirAll(filepath.Join(dir, "Spotifier"), 0o755)
	f, err := os.OpenFile(filepath.Join(dir, "Spotifier", "spotifier.log"), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644)
	if err != nil {
		return
	}
	defer f.Close()
	f.WriteString(time.Now().Format("2006-01-02 15:04:05 ") + msg + "\n")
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
