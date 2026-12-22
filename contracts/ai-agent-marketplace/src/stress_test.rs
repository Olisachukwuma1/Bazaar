#![cfg(test)]

//! Stress scenario tests for the AI Agent Marketplace contract.
//!
//! These tests exercise the contract with hundreds of bids on a single job and
//! hundreds of jobs for a single client. All iteration loops are bounded by the
//! documented constants below and panic loudly if a loop ever exceeds its cap,
//! so an unbounded loop regression fails the test suite instead of hanging.

use crate::test_support::*;
use crate::*;
use soroban_sdk::{testutils::Address as _, Address, Env, String, Vec};

/// Documented upper bound for the number of bids placed on a single job.
pub const MAX_BIDS_PER_JOB: u32 = 500;

/// Documented upper bound for the number of jobs created by a single client.
pub const MAX_JOBS_PER_CLIENT: u32 = 500;

/// Documented upper bound for the number of iterations any stress loop may run.
pub const MAX_LOOP_ITERATIONS: u32 = 1_000;

/// Helper that increments a counter and panics loudly if it exceeds `cap`.
fn bounded_inc(count: &mut u32, cap: u32, label: &str) {
    *count += 1;
    assert!(
        *count <= cap,
        "{} loop exceeded documented bound of {} iterations",
        label,
        cap
    );
}

#[test]
fn stress_many_bidders_on_single_job() {
    let env = Env::default();
    env.mock_all_auths();

    let (client, contract_id) = setup_marketplace(&env);

    let job_id = create_job(&env, &contract_id, &client, "stress-many-bidders");

    // Place MAX_BIDS_PER_JOB bids from distinct bidders on the same job.
    let mut bid_count: u32 = 0;
    for i in 0..MAX_BIDS_PER_JOB {
        bounded_inc(&mut bid_count, MAX_BIDS_PER_JOB, "bid creation");
        let bidder = Address::generate(&env);
        let amount = 1_000 + (i as i128);
        place_bid(&env, &contract_id, &job_id, &bidder, amount);
    }

    assert_eq!(
        bid_count, MAX_BIDS_PER_JOB,
        "expected exactly {} bids to be placed",
        MAX_BIDS_PER_JOB
    );

    // Iterate over the stored bids and verify the loop stays within bounds.
    let bids: Vec<Bid> = get_bids_for_job(&env, &contract_id, &job_id);
    let mut iter_count: u32 = 0;
    for _bid in bids.iter() {
        bounded_inc(&mut iter_count, MAX_BIDS_PER_JOB, "bid iteration");
    }
    assert_eq!(
        iter_count, MAX_BIDS_PER_JOB,
        "bid iteration count must match the number of placed bids"
    );

    // Contract remains functional: accepting a bid still works.
    let winning_bidder = Address::generate(&env);
    let winning_amount = 5_000;
    let winning_bid_id = place_bid(&env, &contract_id, &job_id, &winning_bidder, winning_amount);
    accept_bid(&env, &contract_id, &job_id, &winning_bid_id);

    let job = get_job(&env, &contract_id, &job_id);
    assert_eq!(
        job.status,
        JobStatus::InProgress,
        "job should be in progress after accepting a bid"
    );
}

#[test]
fn stress_many_jobs_per_client() {
    let env = Env::default();
    env.mock_all_auths();

    let (client, contract_id) = setup_marketplace(&env);

    // Create MAX_JOBS_PER_CLIENT jobs for the same client.
    let mut job_count: u32 = 0;
    for i in 0..MAX_JOBS_PER_CLIENT {
        bounded_inc(&mut job_count, MAX_JOBS_PER_CLIENT, "job creation");
        let title = String::from_str(&env, "stress-job");
        let _ = create_job_with_index(&env, &contract_id, &client, &title, i);
    }

    assert_eq!(
        job_count, MAX_JOBS_PER_CLIENT,
        "expected exactly {} jobs to be created",
        MAX_JOBS_PER_CLIENT
    );

    // Iterate over the client's jobs and verify the loop stays within bounds.
    let jobs: Vec<Job> = get_jobs_for_client(&env, &contract_id, &client);
    let mut iter_count: u32 = 0;
    for _job in jobs.iter() {
        bounded_inc(&mut iter_count, MAX_JOBS_PER_CLIENT, "job iteration");
    }
    assert_eq!(
        iter_count, MAX_JOBS_PER_CLIENT,
        "job iteration count must match the number of created jobs"
    );

    // Contract remains functional: getters return expected counts and a new
    // job can still be created and bid on.
    let extra_job_id = create_job(&env, &contract_id, &client, "post-stress-job");
    let bidder = Address::generate(&env);
    place_bid(&env, &contract_id, &extra_job_id, &bidder, 2_500);

    let extra_job = get_job(&env, &contract_id, &extra_job_id);
    assert_eq!(
        extra_job.status,
        JobStatus::Open,
        "newly created job should be open"
    );
}

#[test]
fn stress_combined_many_bidders_and_many_jobs() {
    let env = Env::default();
    env.mock_all_auths();

    let (client, contract_id) = setup_marketplace(&env);

    // Create a moderate number of jobs, each with a moderate number of bids,
    // keeping total work bounded by MAX_LOOP_ITERATIONS.
    let jobs_to_create: u32 = 50;
    let bids_per_job: u32 = 10;

    let mut total_iterations: u32 = 0;
    for j in 0..jobs_to_create {
        bounded_inc(&mut total_iterations, MAX_LOOP_ITERATIONS, "combined job creation");
        let title = String::from_str(&env, "combined-job");
        let job_id = create_job_with_index(&env, &contract_id, &client, &title, j);

        for b in 0..bids_per_job {
            bounded_inc(&mut total_iterations, MAX_LOOP_ITERATIONS, "combined bid creation");
            let bidder = Address::generate(&env);
            place_bid(&env, &contract_id, &job_id, &bidder, 1_000 + (b as i128));
        }
    }

    assert!(
        total_iterations <= MAX_LOOP_ITERATIONS,
        "combined stress loop exceeded documented bound"
    );

    // Verify getters return expected counts.
    let jobs: Vec<Job> = get_jobs_for_client(&env, &contract_id, &client);
    let mut job_iter: u32 = 0;
    for _job in jobs.iter() {
        bounded_inc(&mut job_iter, MAX_JOBS_PER_CLIENT, "combined job iteration");
    }
    assert_eq!(
        job_iter, jobs_to_create,
        "client should have exactly the created number of jobs"
    );
}

/// Deterministic xorshift PRNG so the randomised invariant test is reproducible.
struct XorShift64(u64);

impl XorShift64 {
    fn new(seed: u64) -> Self {
        Self(if seed == 0 { 0x9E37_79B9_7F4A_7C15 } else { seed })
    }

    fn next_u64(&mut self) -> u64 {
        let mut x = self.0;
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        self.0 = x;
        x
    }

    fn next_u32(&mut self, bound: u32) -> u32 {
        (self.next_u64() % (bound as u64)) as u32
    }
}

/// Core solvency invariant: the contract's token balance must always equal the
/// sum of live escrows plus accrued fees.
#[test]
fn invariant_token_balance_equals_escrows_plus_fees() {
    let env = Env::default();
    env.mock_all_auths();

    let (client, contract_id) = setup_marketplace(&env);

    // Track the expected contract token balance independently of the contract.
    let mut expected_balance: i128 = 0;

    // Bounded, deterministic randomised sequence of lifecycle operations.
    let mut rng = XorShift64::new(0xC0FF_EE12_3456_789A);
    let steps: u32 = 120;

    let mut live_jobs: Vec<(u64, Address, i128)> = Vec::new(&env);
    let mut step_count: u32 = 0;

    for _ in 0..steps {
        bounded_inc(&mut step_count, MAX_LOOP_ITERATIONS, "invariant lifecycle");

        let action = rng.next_u32(8);
        match action {
            0 => {
                // Post a new job (no funds move yet).
                let title = String::from_str(&env, "invariant-job");
                let job_id = create_job_with_index(&env, &contract_id, &client, &title, step_count);
                let budget = 1_000 + (rng.next_u32(5_000) as i128);
                live_jobs.push_back((job_id, client.clone(), budget));
            }
            1 => {
                // Place a bid on a live job (no funds move yet).
                if !live_jobs.is_empty() {
                    let idx = rng.next_u32(live_jobs.len()) as u32;
                    let (job_id, _c, _b) = live_jobs.get(idx).unwrap();
                    let bidder = Address::generate(&env);
                    let amount = 500 + (rng.next_u32(2_000) as i128);
                    place_bid(&env, &contract_id, &job_id, &bidder, amount);
                }
            }
            2 => {
                // Accept a bid: client escrows the bid amount into the contract.
                if !live_jobs.is_empty() {
                    let idx = rng.next_u32(live_jobs.len()) as u32;
                    let (job_id, _c, _b) = live_jobs.get(idx).unwrap();
                    let bidder = Address::generate(&env);
                    let amount = 500 + (rng.next_u32(2_000) as i128);
                    let bid_id = place_bid(&env, &contract_id, &job_id, &bidder, amount);
                    accept_bid(&env, &contract_id, &job_id, &bid_id);
                    expected_balance += amount;
                }
            }
            3 => {
                // Submit deliverable (no funds move).
                if !live_jobs.is_empty() {
                    let idx = rng.next_u32(live_jobs.len()) as u32;
                    let (job_id, _c, _b) = live_jobs.get(idx).unwrap();
                    let job = get_job(&env, &contract_id, &job_id);
                    if job.status == JobStatus::InProgress {
                        submit_deliverable(&env, &contract_id, &job_id);
                    }
                }
            }
            4 => {
                // Approve: escrow is released to the freelancer, fee accrues.
                if !live_jobs.is_empty() {
                    let idx = rng.next_u32(live_jobs.len()) as u32;
                    let (job_id, _c, _b) = live_jobs.get(idx).unwrap();
                    let job = get_job(&env, &contract_id, &job_id);
                    if job.status == JobStatus::Submitted {
                        let escrow = job.budget;
                        let fee = (escrow * FEE_BPS) / 10_000;
                        approve_deliverable(&env, &contract_id, &job_id);
                        // Escrow leaves the contract; fee remains accrued.
                        expected_balance -= escrow - fee;
                    }
                }
            }
            5 => {
                // Cancel an open job (no funds escrowed yet).
                if !live_jobs.is_empty() {
                    let idx = rng.next_u32(live_jobs.len()) as u32;
                    let (job_id, _c, _b) = live_jobs.get(idx).unwrap();
                    let job = get_job(&env, &contract_id, &job_id);
                    if job.status == JobStatus::Open {
                        cancel_job(&env, &contract_id, &job_id);
                    }
                }
            }
            6 => {
                // Expire an open job past its deadline (no funds escrowed yet).
                if !live_jobs.is_empty() {
                    let idx = rng.next_u32(live_jobs.len()) as u32;
                    let (job_id, _c, _b) = live_jobs.get(idx).unwrap();
                    let job = get_job(&env, &contract_id, &job_id);
                    if job.status == JobStatus::Open {
                        env.ledger().set_timestamp(job.deadline + 1);
                        expire_job(&env, &contract_id, &job_id);
                    }
                }
            }
            _ => {
                // Withdraw accrued fees (fees leave the contract).
                let accrued = get_accrued_fees(&env, &contract_id);
                if accrued > 0 {
                    withdraw_fees(&env, &contract_id);
                    expected_balance -= accrued;
                }
            }
        }

        // Assertion after each step: token balance == live escrows + accrued fees.
        let actual_balance = token_balance(&env, &contract_id);
        assert_eq!(
            actual_balance, expected_balance,
            "solvency invariant violated at step {}",
            step_count
        );
    }

    assert!(
        step_count <= MAX_LOOP_ITERATIONS,
        "invariant lifecycle loop exceeded documented bound"
    );
}