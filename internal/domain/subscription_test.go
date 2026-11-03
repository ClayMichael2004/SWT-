package domain_test

import (
	"testing"
	"time"

	"swt-backend/internal/domain"
)

func TestBillingCycleValidation(t *testing.T) {
	tests := []struct {
		cycle string
		valid bool
	}{
		{"weekly", true},
		{"monthly", true},
		{"quarterly", true},
		{"yearly", true},
		{"WEEKLY", true},
		{"Monthly", true},
		{"daily", false},
		{"bi-weekly", false},
		{"", false},
		{"random", false},
	}

	for _, tt := range tests {
		got := domain.IsValidBillingCycle(tt.cycle)
		if got != tt.valid {
			t.Errorf("IsValidBillingCycle(%q) = %v; want %v", tt.cycle, got, tt.valid)
		}
	}
}

func TestCurrencyValidation(t *testing.T) {
	tests := []struct {
		currency string
		valid    bool
	}{
		{"USD", true},
		{"EUR", true},
		{"GBP", true},
		{"usd", true},
		{"US", false},
		{"USDD", false},
		{"123", false},
		{"U$D", false},
		{"", false},
	}

	for _, tt := range tests {
		got := domain.IsValidCurrency(tt.currency)
		if got != tt.valid {
			t.Errorf("IsValidCurrency(%q) = %v; want %v", tt.currency, got, tt.valid)
		}
	}
}

func TestCalculateNextBillingDate(t *testing.T) {
	base := time.Date(2026, 1, 15, 0, 0, 0, 0, time.UTC)

	weekly := domain.CalculateNextBillingDate(base, "weekly")
	expectedWeekly := time.Date(2026, 1, 22, 0, 0, 0, 0, time.UTC)
	if !weekly.Equal(expectedWeekly) {
		t.Errorf("weekly next billing = %v; want %v", weekly, expectedWeekly)
	}

	monthly := domain.CalculateNextBillingDate(base, "monthly")
	expectedMonthly := time.Date(2026, 2, 15, 0, 0, 0, 0, time.UTC)
	if !monthly.Equal(expectedMonthly) {
		t.Errorf("monthly next billing = %v; want %v", monthly, expectedMonthly)
	}

	quarterly := domain.CalculateNextBillingDate(base, "quarterly")
	expectedQuarterly := time.Date(2026, 4, 15, 0, 0, 0, 0, time.UTC)
	if !quarterly.Equal(expectedQuarterly) {
		t.Errorf("quarterly next billing = %v; want %v", quarterly, expectedQuarterly)
	}

	yearly := domain.CalculateNextBillingDate(base, "yearly")
	expectedYearly := time.Date(2027, 1, 15, 0, 0, 0, 0, time.UTC)
	if !yearly.Equal(expectedYearly) {
		t.Errorf("yearly next billing = %v; want %v", yearly, expectedYearly)
	}
}

func TestCalculateMonthlyBurnRate(t *testing.T) {
	// Monthly 100 -> 100
	if got := domain.CalculateMonthlyBurnRate(100, "monthly"); got != 100 {
		t.Errorf("monthly burn rate = %f; want 100", got)
	}

	// Quarterly 300 -> 100
	if got := domain.CalculateMonthlyBurnRate(300, "quarterly"); got != 100 {
		t.Errorf("quarterly burn rate = %f; want 100", got)
	}

	// Yearly 1200 -> 100
	if got := domain.CalculateMonthlyBurnRate(1200, "yearly"); got != 100 {
		t.Errorf("yearly burn rate = %f; want 100", got)
	}

	// Zero or negative
	if got := domain.CalculateMonthlyBurnRate(0, "monthly"); got != 0 {
		t.Errorf("zero burn rate = %f; want 0", got)
	}
	if got := domain.CalculateMonthlyBurnRate(-50, "monthly"); got != 0 {
		t.Errorf("negative burn rate = %f; want 0", got)
	}
}
