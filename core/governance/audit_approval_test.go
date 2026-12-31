package governance

import (
	"testing"
	"time"
)

func TestAuditChainApprovalExpiryAndRedaction(t *testing.T) {
	now := time.Date(2026, 12, 30, 15, 0, 0, 0, time.UTC)
	var events []AuditEvent
	events = append(events, AppendAuditEvent(events, "conv1", "h1", "create_council", "topic", now))
	events = append(events, AppendAuditEvent(events, "conv1", "a1", "post_moment", "pending", now.Add(time.Minute)))
	if valid, broken := VerifyAuditChain(events); !valid || broken != -1 {
		t.Fatalf("expected valid audit chain, broken at %d", broken)
	}
	events[1].Detail = "tampered"
	if valid, broken := VerifyAuditChain(events); valid || broken != 1 {
		t.Fatalf("expected tampered chain detection at index 1, got valid=%v broken=%d", valid, broken)
	}

	req := NewApprovalRequest("ap1", "a1", "h1", "@h2", "发一条动态", ActionPostMoment, 300, now)
	if !IsImportantAction(ActionPostMoment, nil) {
		t.Fatal("post_moment must always be in fixed important action list")
	}
	// Non-owner cannot approve
	if err := req.Resolve("h2", true, "", now.Add(time.Hour)); err == nil {
		t.Fatal("non-owner should not approve")
	}
	// Expired after 24h = auto rejected
	if err := req.Resolve("h1", true, "", now.Add(25*time.Hour)); err == nil || req.Status != ApprovalExpired {
		t.Fatalf("expected expiry rejection, status=%s err=%v", req.Status, err)
	}

	redacted := RedactSecret("Authorization: Bearer sk-secretkey1234567890", "sk-secretkey1234567890")
	if ContainsRawCredential(redacted, "sk-secretkey1234567890") {
		t.Fatalf("credential leaked after redaction: %s", redacted)
	}
}
