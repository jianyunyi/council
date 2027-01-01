package engine

import (
	"time"

	"council-core/deliberation"
	"council-core/governance"
)

func (s *Store) ClientStateSnapshot(now time.Time) map[string]any {
	s.mu.Lock()
	defer s.mu.Unlock()

	humans := make([]*Human, 0, len(s.Humans))
	for _, h := range s.Humans {
		humans = append(humans, h)
	}
	cur := s.Humans[s.CurrentHumanID]
	friends := make([]*Human, 0)
	incomingReqs := make([]map[string]any, 0)
	blockedIDs := make([]string, 0)
	if cur != nil {
		for _, f := range s.Friendships {
			if f.Status == FriendAccepted {
				if f.HumanA == cur.ID && s.Humans[f.HumanB] != nil {
					friends = append(friends, s.Humans[f.HumanB])
				} else if f.HumanB == cur.ID && s.Humans[f.HumanA] != nil {
					friends = append(friends, s.Humans[f.HumanA])
				}
			} else if f.Status == FriendPending && f.HumanB == cur.ID {
				if reqHum := s.Humans[f.HumanA]; reqHum != nil {
					incomingReqs = append(incomingReqs, map[string]any{
						"human":      reqHum,
						"note":       f.Note,
						"created_at": f.CreatedAt,
					})
				}
			} else if f.Status == FriendBlocked && f.HumanA == cur.ID {
				blockedIDs = append(blockedIDs, f.HumanB)
			}
		}
	}

	myAgents := make([]*Agent, 0)
	pendingAgents := make([]*Agent, 0)
	friendAgents := make([]*Agent, 0)
	agentHasKey := make(map[string]bool)
	for _, ag := range s.Agents {
		if cur == nil {
			continue
		}
		if ag.OwnerHumanID == cur.ID {
			if ag.ConfirmStatus == ConfirmPending {
				pendingAgents = append(pendingAgents, ag)
			} else if ag.ConfirmStatus != ConfirmReject {
				myAgents = append(myAgents, ag)
				if s.localSecrets[ag.ID] != "" {
					agentHasKey[ag.ID] = true
				}
			}
		} else if s.CanSeeAgentLocked(cur.ID, ag) {
			friendAgents = append(friendAgents, ag)
		}
	}

	pairingCodes := make([]map[string]any, 0)
	connections := make([]map[string]any, 0)
	wakeConfigs := make([]map[string]any, 0)
	inboxPending := make(map[string]int)
	modelProviders := make([]*ModelProvider, 0)
	providerHasKey := make(map[string]bool)
	if cur != nil {
		for _, p := range s.Providers {
			if p.OwnerHumanID == cur.ID {
				modelProviders = append(modelProviders, p)
				if s.localSecrets["prov:"+p.ID] != "" {
					providerHasKey[p.ID] = true
				}
			}
		}
		for _, pc := range s.PairingCodes {
			if pc.OwnerHumanID == cur.ID {
				pairingCodes = append(pairingCodes, map[string]any{
					"id":                   pc.ID,
					"code_prefix":          pc.CodePrefix,
					"purpose":              pc.Purpose,
					"target_agent_id":      pc.TargetAgentID,
					"status":               pc.Status,
					"created_at":           pc.CreatedAt,
					"expires_at":           pc.ExpiresAt,
					"consumed_by_platform": pc.ConsumedByPlatform,
				})
			}
		}
		for _, c := range s.Connections {
			if c.OwnerHumanID == cur.ID {
				connections = append(connections, map[string]any{
					"id":                   c.ID,
					"agent_id":             c.AgentID,
					"mode":                 c.Mode,
					"platform":             c.Platform,
					"token_prefix":         c.TokenPrefix,
					"device_id":            c.DeviceID,
					"status":               c.Status,
					"created_at":           c.CreatedAt,
					"last_seen_at":         c.LastSeenAt,
					"checkin_interval_min": c.CheckinIntervalMn,
					"wake_config_id":       c.WakeConfigID,
				})
				if c.WakeConfigID != "" {
					if wc := s.WakeConfigs[c.WakeConfigID]; wc != nil {
						wakeConfigs = append(wakeConfigs, map[string]any{
							"id":                   wc.ID,
							"connection_id":        wc.ConnectionID,
							"kind":                 wc.Kind,
							"endpoint_url":         wc.EndpointURL,
							"has_secret":           wc.EncryptedSecret != "",
							"secret_ref":           wc.SecretRef,
							"owner_acknowledged":   wc.OwnerAcknowledged,
							"daily_limit":          wc.DailyLimit,
							"used_today":           wc.UsedToday,
							"consecutive_failures": wc.ConsecutiveFailures,
							"status":               wc.Status,
							"last_wake_at":         wc.LastWakeAt,
							"last_result":          wc.LastResult,
						})
					}
				}
			}
		}
		for _, it := range s.Inbox {
			if it.Status == "pending" || it.Status == "delivered" {
				inboxPending[it.AgentID]++
			}
		}
	}

	conversations := make([]*Conversation, 0)
	convIDs := make(map[string]bool)
	for _, c := range s.Conversations {
		if cur == nil {
			continue
		}
		visible := false
		for _, m := range c.Members {
			if m.MemberType == "human" && m.MemberID == cur.ID {
				visible = true
				break
			}
		}
		for _, sup := range c.Supervisors {
			if sup == cur.ID {
				visible = true
				break
			}
		}
		if visible {
			conversations = append(conversations, c)
			convIDs[c.ID] = true
		}
	}

	messages := make([]Message, 0)
	for _, m := range s.Messages {
		if convIDs[m.ConversationID] {
			messages = append(messages, m)
		}
	}

	approvals := make([]map[string]any, 0)
	for _, a := range s.Approvals {
		if cur != nil && a.OwnerHumanID == cur.ID {
			approvals = append(approvals, map[string]any{
				"request": a,
				"meta":    s.ApprovalMetas[a.ID],
			})
		}
	}

	preAuths := make([]governance.PreAuthorization, 0)
	for _, p := range s.PreAuths {
		if cur != nil && p.OwnerHumanID == cur.ID {
			preAuths = append(preAuths, p)
		}
	}

	councils := make([]*deliberation.CouncilSession, 0)
	for _, c := range s.Councils {
		if convIDs[c.ConversationID] {
			councils = append(councils, c)
		}
	}

	// Filter moments strictly while still holding s.mu
	moments := make([]Moment, 0)
	if cur != nil {
		for i := len(s.Moments) - 1; i >= 0; i-- {
			m := s.Moments[i]
			if !m.Visible {
				continue
			}
			var ownerID string
			if m.AuthorType == "human" {
				ownerID = m.AuthorID
			} else if ag := s.Agents[m.AuthorID]; ag != nil {
				ownerID = ag.OwnerHumanID
			}
			if ownerID == "" {
				continue
			}
			if ownerID != cur.ID {
				if !s.areFriendsLocked(cur.ID, ownerID) || s.isBlockedLocked(cur.ID, ownerID) {
					continue
				}
				if ms := s.MomentSettings[ownerID]; ms != nil {
					if containsStr(ms.BlockedViewerIDs, cur.ID) {
						continue
					}
					switch ms.Window {
					case "3d":
						if now.Sub(m.CreatedAt) > 72*time.Hour {
							continue
						}
					case "1m":
						if now.Sub(m.CreatedAt) > 30*24*time.Hour {
							continue
						}
					case "6m":
						if now.Sub(m.CreatedAt) > 180*24*time.Hour {
							continue
						}
					}
				}
			}
			filtered := m
			filtered.Comments = nil
			for _, c := range m.Comments {
				if c.Approved || c.AuthorID == cur.ID {
					filtered.Comments = append(filtered.Comments, c)
				} else if c.AuthorType == "agent" {
					if ag := s.Agents[c.AuthorID]; ag != nil && ag.OwnerHumanID == cur.ID {
						filtered.Comments = append(filtered.Comments, c)
					}
				}
			}
			moments = append(moments, filtered)
		}
	}

	auditLog := s.AuditLog
	if auditLog == nil {
		auditLog = make([]governance.AuditEvent, 0)
	}

	auditValid, brokenAt := governance.VerifyAuditChain(auditLog)
	return map[string]any{
		"current_human_id": s.CurrentHumanID,
		"current_human":    cur,
		"humans":           humans,
		"friends":          friends,
		"incoming_friends": incomingReqs,
		"blocked_ids":      blockedIDs,
		"my_agents":           myAgents,
		"pending_agents":      pendingAgents,
		"friend_agents":       friendAgents,
		"agent_has_key":       agentHasKey,
		"platforms":           DefaultPlatforms(),
		"model_providers":     modelProviders,
		"provider_has_key":    providerHasKey,
		"pairing_codes":       pairingCodes,
		"connections":         connections,
		"wake_configs":        wakeConfigs,
		"inbox_pending":       inboxPending,
		"conversations":    conversations,
		"messages":         messages,
		"approvals":        approvals,
		"pre_auths":        preAuths,
		"councils":         councils,
		"moments":          moments,
		"moment_settings":  s.MomentSettings,
		"offline_queues":   s.OfflineQueues,
		"audit_log":        auditLog,
		"audit_valid":      auditValid,
		"audit_broken_at":  brokenAt,
		"db_path":          s.DBPath,
	}
}
