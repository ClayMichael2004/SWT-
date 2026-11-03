package domain

import (
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
)

// UUIDToPgtype converts google/uuid to pgtype.UUID
func UUIDToPgtype(u uuid.UUID) pgtype.UUID {
	return pgtype.UUID{Bytes: u, Valid: true}
}

// PgtypeToUUID converts pgtype.UUID to google/uuid
func PgtypeToUUID(p pgtype.UUID) uuid.UUID {
	return uuid.UUID(p.Bytes)
}

// TextToPgtype converts string to pgtype.Text (omits empty as null)
func TextToPgtype(s string) pgtype.Text {
	s = strings.TrimSpace(s)
	if s == "" {
		return pgtype.Text{Valid: false}
	}
	return pgtype.Text{String: s, Valid: true}
}

// PgtypeToText converts pgtype.Text to Go string
func PgtypeToText(p pgtype.Text) string {
	if !p.Valid {
		return ""
	}
	return p.String
}

// DateToPgtype converts time.Time to pgtype.Date
func DateToPgtype(t time.Time) pgtype.Date {
	return pgtype.Date{Time: t, Valid: true}
}

// PgtypeToDate converts pgtype.Date to time.Time
func PgtypeToDate(p pgtype.Date) time.Time {
	return p.Time
}

// Float64ToNumeric converts float64 to pgtype.Numeric
func Float64ToNumeric(val float64) pgtype.Numeric {
	var n pgtype.Numeric
	_ = n.Scan(fmt.Sprintf("%.2f", val))
	return n
}

// NumericToFloat64 converts pgtype.Numeric to float64
func NumericToFloat64(p pgtype.Numeric) float64 {
	f, _ := p.Float64Value()
	return f.Float64
}

// TimestamptzToPgtype converts time.Time to pgtype.Timestamptz
func TimestamptzToPgtype(t time.Time) pgtype.Timestamptz {
	return pgtype.Timestamptz{Time: t, Valid: true}
}

// PgtypeToTimestamptz converts pgtype.Timestamptz to time.Time
func PgtypeToTimestamptz(p pgtype.Timestamptz) time.Time {
	return p.Time
}
