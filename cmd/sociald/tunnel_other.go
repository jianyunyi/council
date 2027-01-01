//go:build !windows

package main

import "os/exec"

func hideWindowAttr(_ *exec.Cmd) {}

func nullKnownHostsFile() string {
	return "/dev/null"
}
