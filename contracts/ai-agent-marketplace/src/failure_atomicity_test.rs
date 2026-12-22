#![cfg(test)]

use soroban_sdk::{
    testutils::{Address as _, Events},
    Address, BytesN, Env, IntoVal, Symbol, Val, Vec,
};

use crate::test_support::{snapshot_state, setup_contract, TestContext};
use crate::{
    ContractError, JobStatus, MarketplaceContract, MarketplaceContractClient,
};

/// A single failure case in the table-driven harness.
struct FailureCase {
    name: &'static str,
    /// Invokes the failing call and returns the result. Must return `Err` or panic.
    invoke: fn(&TestContext) -> Result<(), ContractError>,
}

/// Asserts that a failing call emits no events and leaves contract state untouched.
fn assert_failure_is_atomic(case: &FailureCase) {
    let ctx = setup_contract();

    let state_before = snapshot_state(&ctx.env);
    let events_before = ctx.env.events().all().len();

    let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        (case.invoke)(&ctx)
    }));

    let failed = match result {
        Ok(Ok(())) => panic!("case `{}` unexpectedly succeeded", case.name),
        Ok(Err(_)) => true,
        Err(_) => true,
    };
    assert!(failed, "case `{}` must fail", case.name);

    let events_after = ctx.env.events().all().len();
    assert_eq!(
        events_before, events_after,
        "case `{}` emitted events despite failing",
        case.name
    );

    let state_after = snapshot_state(&ctx.env);
    assert_eq!(
        state_before, state_after,
        "case `{}` mutated state despite failing",
        case.name
    );
}

fn unauthorized_admin_call(ctx: &TestContext) -> Result<(), ContractError> {
    let attacker = Address::generate(&ctx.env);
    ctx.client
        .mock_auths(&[])
        .set_paused(&attacker, &true);
    Ok(())
}

fn invalid_config(ctx: &TestContext) -> Result<(), ContractError> {
    let admin = ctx.admin.clone();
    ctx.client
        .mock_auths(&[soroban_sdk::testutils::MockAuth {
            address: &admin,
            invoke: &soroban_sdk::testutils::MockAuthInvoke {
                contract: &ctx.contract_id,
                fn_name: "set_fee_bps",
                args: (10_001u32,).into_val(&ctx.env),
                sub_invokes: &[],
            },
        }])
        .set_fee_bps(&admin, &10_001u32);
    Ok(())
}

fn insufficient_balance(ctx: &TestContext) -> Result<(), ContractError> {
    let client = Address::generate(&ctx.env);
    let job_id = ctx.create_open_job(&client);
    let freelancer = Address::generate(&ctx.env);
    ctx.client
        .mock_auths(&[soroban_sdk::testutils::MockAuth {
            address: &freelancer,
            invoke: &soroban_sdk::testutils::MockAuthInvoke {
                contract: &ctx.contract_id,
                fn_name: "place_bid",
                args: (job_id, freelancer.clone(), 1_000_000i128).into_val(&ctx.env),
                sub_invokes: &[],
            },
        }])
        .place_bid(&freelancer, &job_id, &1_000_000i128);
    Ok(())
}

fn paused_contract(ctx: &TestContext) -> Result<(), ContractError> {
    ctx.pause();
    let client = Address::generate(&ctx.env);
    ctx.create_open_job(&client);
    Ok(())
}

fn denylisted_address(ctx: &TestContext) -> Result<(), ContractError> {
    let blocked = Address::generate(&ctx.env);
    ctx.denylist(&blocked);
    let client = Address::generate(&ctx.env);
    ctx.create_open_job(&client);
    Ok(())
}

fn invalid_job_status_transition(ctx: &TestContext) -> Result<(), ContractError> {
    let client = Address::generate(&ctx.env);
    let job_id = ctx.create_open_job(&client);
    // Completing an open (unassigned) job is an invalid transition.
    ctx.client
        .mock_auths(&[soroban_sdk::testutils::MockAuth {
            address: &client,
            invoke: &soroban_sdk::testutils::MockAuthInvoke {
                contract: &ctx.contract_id,
                fn_name: "complete_job",
                args: (job_id,).into_val(&ctx.env),
                sub_invokes: &[],
            },
        }])
        .complete_job(&client, &job_id);
    Ok(())
}

fn bid_on_non_open_job(ctx: &TestContext) -> Result<(), ContractError> {
    let client = Address::generate(&ctx.env);
    let job_id = ctx.create_open_job(&client);
    ctx.cancel_job(&client, job_id);
    let freelancer = Address::generate(&ctx.env);
    ctx.client
        .mock_auths(&[soroban_sdk::testutils::MockAuth {
            address: &freelancer,
            invoke: &soroban_sdk::testutils::MockAuthInvoke {
                contract: &ctx.contract_id,
                fn_name: "place_bid",
                args: (job_id, freelancer.clone(), 500i128).into_val(&ctx.env),
                sub_invokes: &[],
            },
        }])
        .place_bid(&freelancer, &job_id, &500i128);
    Ok(())
}

fn accept_expired_bid(ctx: &TestContext) -> Result<(), ContractError> {
    let client = Address::generate(&ctx.env);
    let job_id = ctx.create_open_job(&client);
    let freelancer = Address::generate(&ctx.env);
    let bid_id = ctx.place_bid(&freelancer, job_id, 500i128);
    ctx.advance_ledger_past_bid_expiry();
    ctx.client
        .mock_auths(&[soroban_sdk::testutils::MockAuth {
            address: &client,
            invoke: &soroban_sdk::testutils::MockAuthInvoke {
                contract: &ctx.contract_id,
                fn_name: "accept_bid",
                args: (job_id, bid_id).into_val(&ctx.env),
                sub_invokes: &[],
            },
        }])
        .accept_bid(&client, &job_id, &bid_id);
    Ok(())
}

#[test]
fn failed_calls_emit_no_events_and_leave_state_untouched() {
    let cases: Vec<FailureCase> = std::vec![
        FailureCase {
            name: "unauthorized_admin_call",
            invoke: unauthorized_admin_call,
        },
        FailureCase {
            name: "invalid_config",
            invoke: invalid_config,
        },
        FailureCase {
            name: "insufficient_balance",
            invoke: insufficient_balance,
        },
        FailureCase {
            name: "paused_contract",
            invoke: paused_contract,
        },
        FailureCase {
            name: "denylisted_address",
            invoke: denylisted_address,
        },
        FailureCase {
            name: "invalid_job_status_transition",
            invoke: invalid_job_status_transition,
        },
        FailureCase {
            name: "bid_on_non_open_job",
            invoke: bid_on_non_open_job,
        },
        FailureCase {
            name: "accept_expired_bid",
            invoke: accept_expired_bid,
        },
    ];

    for case in cases.iter() {
        assert_failure_is_atomic(case);
    }
}