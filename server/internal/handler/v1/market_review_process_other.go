//go:build !unix

package v1

import "os/exec"

// CommandContext supplies the platform's process cancellation.
func cancelReviewProcessTree(cmd *exec.Cmd) {}
