package service

import (
	"context"

	"swt-backend/internal/repository/postgres"

	"github.com/jackc/pgx/v5/pgxpool"
)

// TxRunner executes a function within an atomic PostgreSQL transaction.
type TxRunner interface {
	RunInTx(ctx context.Context, fn func(q postgres.Querier) error) error
}

// PGXTxRunner implements TxRunner backed by a pgxpool.Pool.
type PGXTxRunner struct {
	pool *pgxpool.Pool
}

func NewPGXTxRunner(pool *pgxpool.Pool) *PGXTxRunner {
	return &PGXTxRunner{pool: pool}
}

func (r *PGXTxRunner) RunInTx(ctx context.Context, fn func(q postgres.Querier) error) error {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return err
	}

	committed := false
	defer func() {
		if !committed {
			_ = tx.Rollback(context.Background())
		}
	}()

	qtx := postgres.New(tx)
	if err := fn(qtx); err != nil {
		return err
	}

	if err := tx.Commit(ctx); err != nil {
		return err
	}
	committed = true
	return nil
}
