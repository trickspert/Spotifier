package main

import (
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"unsafe"
)

// install makes Spotifier a normal installed app the first time it's opened:
// it copies itself to %LOCALAPPDATA%\Programs\Spotifier and adds Start menu and
// desktop shortcuts. Opening a newer Spotifier.exe later updates that copy.
func install() {
	self, err := os.Executable()
	if err != nil {
		return
	}
	dir := filepath.Join(os.Getenv("LOCALAPPDATA"), "Programs", "Spotifier")
	dest := filepath.Join(dir, "Spotifier.exe")
	if strings.EqualFold(filepath.Clean(self), filepath.Clean(dest)) {
		return // already running the installed copy
	}
	if os.MkdirAll(dir, 0o755) != nil || copyFile(self, dest) != nil {
		return // couldn't install (e.g. the installed copy is open): just run from here
	}
	q := func(p string) string { return "'" + strings.ReplaceAll(p, "'", "''") + "'" }
	ps := ""
	for _, folder := range []string{"Programs", "Desktop"} { // Start menu and desktop (works with OneDrive desktops too)
		ps += "$s=(New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('" + folder + "')) 'Spotifier.lnk'));" +
			"$s.TargetPath=" + q(dest) + ";$s.WorkingDirectory=" + q(dir) + ";$s.IconLocation=" + q(dest+",0") + ";$s.Description='Spotifier';$s.Save();"
	}
	cmd := exec.Command("powershell", "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", ps)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
	cmd.Run()
}

func copyFile(src, dst string) error {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	tmp := dst + ".new"
	out, err := os.Create(tmp)
	if err != nil {
		return err
	}
	if _, err = io.Copy(out, in); err != nil {
		out.Close()
		return err
	}
	out.Close()
	return os.Rename(tmp, dst)
}

func fail(msg string) {
	logf("error: " + msg)
	user32 := syscall.NewLazyDLL("user32.dll")
	t, _ := syscall.UTF16PtrFromString("Spotifier")
	m, _ := syscall.UTF16PtrFromString(msg)
	user32.NewProc("MessageBoxW").Call(0, uintptr(unsafe.Pointer(m)), uintptr(unsafe.Pointer(t)), 0x10)
}

func hide(cmd *exec.Cmd) { cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true} }
