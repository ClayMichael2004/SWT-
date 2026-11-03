package domain_test

import (
	"testing"
	"time"

	"swt-backend/internal/domain"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
)

func TestTypeConversions(t *testing.T) {
	// UUID
	origUUID := uuid.New()
	pgUUID := domain.UUIDToPgtype(origUUID)
	if !pgUUID.Valid || pgUUID.Bytes != origUUID {
		t.Errorf("UUIDToPgtype failed: got %v", pgUUID)
	}
	backUUID := domain.PgtypeToUUID(pgUUID)
	if backUUID != origUUID {
		t.Errorf("PgtypeToUUID failed: got %v, want %v", backUUID, origUUID)
	}

	// Text
	text := "Test String"
	pgText := domain.TextToPgtype(text)
	if !pgText.Valid || pgText.String != text {
		t.Errorf("TextToPgtype failed: got %v", pgText)
	}
	if got := domain.PgtypeToText(pgText); got != text {
		t.Errorf("PgtypeToText failed: got %v, want %v", got, text)
	}
	emptyPgText := domain.TextToPgtype("")
	if emptyPgText.Valid {
		t.Errorf("expected empty string to result in invalid text pgtype")
	}
	if got := domain.PgtypeToText(emptyPgText); got != "" {
		t.Errorf("expected empty string for invalid pgtype.Text, got %q", got)
	}

	// Date
	now := time.Now().Truncate(24 * time.Hour)
	pgDate := domain.DateToPgtype(now)
	if !pgDate.Valid || !pgDate.Time.Equal(now) {
		t.Errorf("DateToPgtype failed: got %v, want %v", pgDate.Time, now)
	}
	if got := domain.PgtypeToDate(pgDate); !got.Equal(now) {
		t.Errorf("PgtypeToDate failed: got %v, want %v", got, now)
	}

	// Numeric / Float64
	val := 123.45
	pgNum := domain.Float64ToNumeric(val)
	if !pgNum.Valid {
		t.Errorf("Float64ToNumeric resulted in invalid numeric")
	}
	numVal := domain.NumericToFloat64(pgNum)
	if numVal < 123.44 || numVal > 123.46 {
		t.Errorf("NumericToFloat64 = %f, want %f", numVal, val)
	}
	invalidNum := pgtype.Numeric{Valid: false}
	if got := domain.NumericToFloat64(invalidNum); got != 0 {
		t.Errorf("expected 0 for invalid numeric, got %f", got)
	}

	// Timestamptz
	tNow := time.Now().UTC().Truncate(time.Second)
	pgTz := domain.TimestamptzToPgtype(tNow)
	if !pgTz.Valid || !pgTz.Time.Equal(tNow) {
		t.Errorf("TimestamptzToPgtype failed: got %v, want %v", pgTz.Time, tNow)
	}
	if got := domain.PgtypeToTimestamptz(pgTz); !got.Equal(tNow) {
		t.Errorf("PgtypeToTimestamptz failed: got %v, want %v", got, tNow)
	}
}
