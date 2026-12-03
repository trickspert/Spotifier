//go:build !windows

package main

import "os/exec"

func install()            {}
func hide(cmd *exec.Cmd) {}
