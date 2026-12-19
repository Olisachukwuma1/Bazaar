#![cfg(test)]
use super::{test_support, Error};
use soroban_sdk::{testutils::Address as _, Address, Env, String, Vec};

#[test]
fn approve_deliverable_job_not_completed() {
    let e = Env::default();
    let admin = Address::generate(&e);
    let client = Address::generate(&e);
    let usdc = test_support::token(&e);
    let m = test_support::init_client(&e, &admin, &usdc);
    let job = m
        .post_job(
            &client,
            &String::from_str(&e, "t"),
            &String::from_str(&e, "d"),
            &Vec::from_array(&e, [String::from_str(&e, "nlp")]),
            &10_000_000,
            &7,
        )
        .unwrap();
    let r = m.try_approve_deliverable(&client, &job);
    assert_eq!(r, Err(Ok(Error::JobNotCompleted)));
}

#[test]
fn approve_deliverable_requires_client_auth() {
    let e = Env::default();
    let admin = Address::generate(&e);
    let client = Address::generate(&e);
    let usdc = test_support::token(&e);
    let m = test_support::init_client(&e, &admin, &usdc);
    let job = m
        .post_job(
            &client,
            &String::from_str(&e, "t"),
            &String::from_str(&e, "d"),
            &Vec::from_array(&e, [String::from_str(&e, "nlp")]),
            &10_000_000,
            &7,
        )
        .unwrap();

    test_support::assert_requires_auth(&e, &client, || {
        m.try_approve_deliverable(&client, &job)
    });
}

#[test]
fn approve_deliverable_rejects_wrong_signer() {
    let e = Env::default();
    let admin = Address::generate(&e);
    let client = Address::generate(&e);
    let other = Address::generate(&e);
    let usdc = test_support::token(&e);
    let m = test_support::init_client(&e, &admin, &usdc);
    let job = m
        .post_job(
            &client,
            &String::from_str(&e, "t"),
            &String::from_str(&e, "d"),
            &Vec::from_array(&e, [String::from_str(&e, "nlp")]),
            &10_000_000,
            &7,
        )
        .unwrap();

    test_support::assert_rejects_wrong_signer(&e, &client, &other, || {
        m.try_approve_deliverable(&client, &job)
    });
}