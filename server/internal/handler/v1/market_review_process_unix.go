//go:build unix

package v1

import (
	"errors"
	"os"
	"os/exec"
	"syscall"
)

// The Python worker launches curl and the importer. Cancel the whole attempt together.
func cancelReviewProcessTree(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	cmd.Cancel = func() error {
		err := syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL)
		if errors.Is(err, syscall.ESRCH) {
			return os.ErrProcessDone
		}
		return err
	}
}
