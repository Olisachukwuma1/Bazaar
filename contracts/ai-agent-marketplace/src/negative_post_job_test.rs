#![cfg(test)]
use super::{test_support, Error};
use soroban_sdk::{testutils::Address as _, Address, Env, String, Vec};
#[test]
fn post_job_insufficient_budget() {
    let e = Env::default();
    e.mock_all_auths();
    let admin = Address::generate(&e);
    let client = Address::generate(&e);
    let usdc = test_support::token(&e);
    let m = test_support::init_client(&e, &admin, &usdc);
    let r = m.try_post_job(&client, &String::from_str(&e, "t"), &String::from_str(&e, "d"), &Vec::from_array(&e, [String::from_str(&e, "nlp")]), &1, &7);
    assert_eq!(r, Err(Ok(Error::InsufficientBudget)));
}
#[test]
fn post_job_invalid_deadline() {
    let e = Env::default();
    e.mock_all_auths();
    let admin = Address::generate(&e);
    let client = Address::generate(&e);
    let usdc = test_support::token(&e);
    let m = test_support::init_client(&e, &admin, &usdc);
    let r = m.try_post_job(&client, &String::from_str(&e, "t"), &String::from_str(&e, "d"), &Vec::from_array(&e, [String::from_str(&e, "nlp")]), &10_000_000, &0);
    assert_eq!(r, Err(Ok(Error::InvalidDeadline)));
}

#[test]
fn post_job_accepts_minimum_budget_edge() {
    let e = Env::default();
    e.mock_all_auths();
    let admin = Address::generate(&e);
    let client = Address::generate(&e);
    let usdc = test_support::token(&e);
    let m = test_support::init_client(&e, &admin, &usdc);
    let r = m.try_post_job(
        &client,
        &String::from_str(&e, "minimum"),
        &String::from_str(&e, "d"),
        &Vec::from_array(&e, [String::from_str(&e, "nlp")]),
        &10_000_000,
        &7,
    );
    assert!(r.is_ok());
}

#[test]
fn post_job_accepts_and_rejects_configured_maximum_edges() {
    let e = Env::default();
    e.mock_all_auths();
    let admin = Address::generate(&e);
    let client = Address::generate(&e);
    let usdc = test_support::token(&e);
    let m = test_support::init_client(&e, &admin, &usdc);

    m.set_max_job_budget(&admin, &10_000_000).unwrap();
    let at_max = m.try_post_job(
        &client,
        &String::from_str(&e, "at max"),
        &String::from_str(&e, "d"),
        &Vec::from_array(&e, [String::from_str(&e, "nlp")]),
        &10_000_000,
        &7,
    );
    assert!(at_max.is_ok());

    let above_max = m.try_post_job(
        &client,
        &String::from_str(&e, "above max"),
        &String::from_str(&e, "d"),
        &Vec::from_array(&e, [String::from_str(&e, "nlp")]),
        &10_000_001,
        &7,
    );
    assert_eq!(above_max, Err(Ok(Error::InvalidBudget)));
}

#[test]
fn max_job_budget_rejects_unreasonable_values() {
    let e = Env::default();
    e.mock_all_auths();
    let admin = Address::generate(&e);
    let usdc = test_support::token(&e);
    let m = test_support::init_client(&e, &admin, &usdc);

    assert_eq!(
        m.try_set_max_job_budget(&admin, &9_999_999),
        Err(Ok(Error::InvalidConfig))
    );
    assert_eq!(
        m.try_set_max_job_budget(&admin, &(1_000_000 * 10_000_000 + 1)),
        Err(Ok(Error::InvalidConfig))
    );
}