package domain

import (
	"strings"
	"time"

	"github.com/google/uuid"
)

type BillingCycle string

const (
	BillingCycleWeekly    BillingCycle = "weekly"
	BillingCycleMonthly   BillingCycle = "monthly"
	BillingCycleQuarterly BillingCycle = "quarterly"
	BillingCycleYearly    BillingCycle = "yearly"
)

func IsValidBillingCycle(cycle string) bool {
	switch BillingCycle(strings.ToLower(cycle)) {
	case BillingCycleWeekly, BillingCycleMonthly, BillingCycleQuarterly, BillingCycleYearly:
		return true
	default:
		return false
	}
}

func IsValidCurrency(currency string) bool {
	c := strings.TrimSpace(currency)
	if len(c) != 3 {
		return false
	}
	for _, r := range c {
		if (r < 'A' || r > 'Z') && (r < 'a' || r > 'z') {
			return false
		}
	}
	return true
}

// CalculateNextBillingDate calculates the subsequent billing date based on recurrence interval
func CalculateNextBillingDate(from time.Time, cycle string) time.Time {
	switch BillingCycle(strings.ToLower(cycle)) {
	case BillingCycleWeekly:
		return from.AddDate(0, 0, 7)
	case BillingCycleMonthly:
		return from.AddDate(0, 1, 0)
	case BillingCycleQuarterly:
		return from.AddDate(0, 3, 0)
	case BillingCycleYearly:
		return from.AddDate(1, 0, 0)
	default:
		return from.AddDate(0, 1, 0)
	}
}

// CalculateMonthlyBurnRate normalizes recurring amount to an approximate monthly expense
func CalculateMonthlyBurnRate(amount float64, cycle string) float64 {
	if amount <= 0 {
		return 0
	}
	switch BillingCycle(strings.ToLower(cycle)) {
	case BillingCycleWeekly:
		return (amount * 52.0) / 12.0
	case BillingCycleMonthly:
		return amount
	case BillingCycleQuarterly:
		return amount / 3.0
	case BillingCycleYearly:
		return amount / 12.0
	default:
		return amount
	}
}

// IsValidReminderTime validates 24-hour HH:MM strings (00:00 through 23:59)
func IsValidReminderTime(t string) bool {
	trimmed := strings.TrimSpace(t)
	if len(trimmed) != 5 || trimmed[2] != ':' {
		return false
	}
	h1, h2 := trimmed[0], trimmed[1]
	m1, m2 := trimmed[3], trimmed[4]
	if h1 < '0' || h1 > '9' || h2 < '0' || h2 > '9' || m1 < '0' || m1 > '9' || m2 < '0' || m2 > '9' {
		return false
	}
	hour := int(h1-'0')*10 + int(h2-'0')
	minute := int(m1-'0')*10 + int(m2-'0')
	return hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59
}

type Subscription struct {
	ID                 uuid.UUID `json:"id"`
	UserID             uuid.UUID `json:"user_id"`
	Name               string    `json:"name"`
	Category           string    `json:"category"`
	Amount             float64   `json:"amount"`
	Currency           string    `json:"currency"`
	BillingCycle       string    `json:"billing_cycle"`
	NextBillingDate    time.Time `json:"next_billing_date"`
	ReminderDaysBefore int32     `json:"reminder_days_before"`
	ReminderTime       string    `json:"reminder_time"`
	IsActive           bool      `json:"is_active"`
	CreatedAt          time.Time `json:"created_at"`
	UpdatedAt          time.Time `json:"updated_at"`
}
