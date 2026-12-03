//go:build !windows

package main

import (
	"fmt"
	"os/exec"
)

func install()           {}
func hide(cmd *exec.Cmd) {}

func fail(msg string) { logf("error: " + msg); fmt.Println(msg) }
