DB_URL ?= postgres://postgres:postgres@localhost:5433/tracker_db?sslmode=disable

.PHONY: all build run test sqlc-gen migrate-up migrate-down docker-build

all: build

build:
	go build -o bin/api ./backend/cmd/api/main.go

run:
	DATABASE_URL="$(DB_URL)" go run backend/cmd/api/main.go

test:
	go test -v -race ./...

sqlc-gen:
	sqlc generate

migrate-up:
	migrate -path db/migrations -database "$(DB_URL)" -verbose up

migrate-down:
	migrate -path db/migrations -database "$(DB_URL)" -verbose down 1

docker-build:
	docker build -t swt-backend:latest .
