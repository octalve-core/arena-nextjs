-- Spike: the money core of Data Arena on Postgres. Not used by the app.
-- Money is numeric(18,2): Mongo stores balances as doubles, so 0.1 added ten times is not 1.
drop table if exists wallet_history, transactions, wallets cascade;

create table wallets (
	id uuid primary key default gen_random_uuid(),
	user_id text not null unique,
	wallet_id text not null unique,
	-- Four pockets, each with a test-domain twin (the Mongo document has the same eight fields).
	-- No "check (>= 0)": the agent may record a purchase that already happened, which can take a balance below
	-- zero (tests/unit/transactions-service.test.ts); only a guarded debit refuses to.
	available numeric(18, 2) not null default 0,
	commission numeric(18, 2) not null default 0,
	bonus numeric(18, 2) not null default 0,
	referral numeric(18, 2) not null default 0,
	test_available numeric(18, 2) not null default 0,
	test_commission numeric(18, 2) not null default 0,
	test_bonus numeric(18, 2) not null default 0,
	test_referral numeric(18, 2) not null default 0
);

create table transactions (
	id uuid primary key default gen_random_uuid(),
	user_id text not null,
	item_id text not null,
	status boolean not null default true,
	charged boolean,
	code int not null default 200,
	amount numeric(18, 2) not null,
	-- the provider's answer and the purchase details: documents, as in Mongo (jsonb keeps them queryable)
	properties jsonb,
	created_at timestamptz not null default now()
);
create index on transactions (user_id, created_at desc);
create index transactions_pending on transactions (((properties -> 'resData' ->> 'code')::int));

create table wallet_history (
	id uuid primary key default gen_random_uuid(),
	transaction_id uuid references transactions (id) on delete cascade,
	user_id text not null,
	amount numeric(18, 2) not null,
	prev_balance numeric(18, 2) not null,
	balance numeric(18, 2) not null,
	title text not null default 'wallet',
	created_at timestamptz not null default now()
);
