//go:build windows

package main

import (
	"os/exec"
	"syscall"
)

func hideWindowAttr(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{
		HideWindow:    true,
		CreationFlags: 0x08000000, // CREATE_NO_WINDOW
	}
}

func nullKnownHostsFile() string {
	return "NUL"
}
