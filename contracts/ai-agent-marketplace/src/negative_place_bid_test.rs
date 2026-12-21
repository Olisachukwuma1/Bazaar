#![cfg(test)]
use super::{test_support, Error};
use soroban_sdk::{testutils::Address as _, Address, Env, String, Vec};
#[test]
fn place_bid_job_not_open() {
    let e = Env::default();
    let admin = Address::generate(&e);
    let client = Address::generate(&e);
    let agent = Address::generate(&e);
    let usdc = test_support::token(&e);
    let m = test_support::init_client(&e, &admin, &usdc);
    test_support::with_auths(&e, &[&admin, &client, &agent], || {
        m.register_agent(&agent, &String::from_str(&e, "A"), &String::from_str(&e, "d"), &Vec::from_array(&e, [String::from_str(&e, "nlp")]), &50_000_000, &String::from_str(&e, "ipfs://a")).unwrap();
        let job = m.post_job(&client, &String::from_str(&e, "t"), &String::from_str(&e, "d"), &Vec::from_array(&e, [String::from_str(&e, "nlp")]), &10_000_000, &7).unwrap();
        m.cancel_job(&client, &job).unwrap();
        let r = m.try_place_bid(&agent, &job, &8_000_000, &5, &String::from_str(&e, "p"), &0);
        assert_eq!(r, Err(Ok(Error::JobNotOpen)));
    });
}

#[test]
fn place_bid_requires_agent_auth() {
    let e = Env::default();
    let admin = Address::generate(&e);
    let client = Address::generate(&e);
    let agent = Address::generate(&e);
    let usdc = test_support::token(&e);
    let m = test_support::init_client(&e, &admin, &usdc);
    let job = test_support::with_auths(&e, &[&admin, &client, &agent], || {
        m.register_agent(&agent, &String::from_str(&e, "A"), &String::from_str(&e, "d"), &Vec::from_array(&e, [String::from_str(&e, "nlp")]), &50_000_000, &String::from_str(&e, "ipfs://a")).unwrap();
        m.post_job(&client, &String::from_str(&e, "t"), &String::from_str(&e, "d"), &Vec::from_array(&e, [String::from_str(&e, "nlp")]), &10_000_000, &7).unwrap()
    });
    // No signer for the agent: place_bid must fail.
    let r = test_support::with_auths(&e, &[], || {
        m.try_place_bid(&agent, &job, &8_000_000, &5, &String::from_str(&e, "p"), &0)
    });
    assert!(r.is_err());
}

#[test]
fn place_bid_rejects_wrong_signer() {
    let e = Env::default();
    let admin = Address::generate(&e);
    let client = Address::generate(&e);
    let agent = Address::generate(&e);
    let other = Address::generate(&e);
    let usdc = test_support::token(&e);
    let m = test_support::init_client(&e, &admin, &usdc);
    let job = test_support::with_auths(&e, &[&admin, &client, &agent], || {
        m.register_agent(&agent, &String::from_str(&e, "A"), &String::from_str(&e, "d"), &Vec::from_array(&e, [String::from_str(&e, "nlp")]), &50_000_000, &String::from_str(&e, "ipfs://a")).unwrap();
        m.post_job(&client, &String::from_str(&e, "t"), &String::from_str(&e, "d"), &Vec::from_array(&e, [String::from_str(&e, "nlp")]), &10_000_000, &7).unwrap()
    });
    // A different address signs instead of the agent: place_bid must fail.
    let r = test_support::with_auths(&e, &[&other], || {
        m.try_place_bid(&agent, &job, &8_000_000, &5, &String::from_str(&e, "p"), &0)
    });
    assert!(r.is_err());
}

#[test]
fn place_bid_rejects_zero_amount() {
    let e = Env::default();
    let admin = Address::generate(&e);
    let client = Address::generate(&e);
    let agent = Address::generate(&e);
    let usdc = test_support::token(&e);
    let m = test_support::init_client(&e, &admin, &usdc);
    let job = test_support::with_auths(&e, &[&admin, &client, &agent], || {
        m.register_agent(&agent, &String::from_str(&e, "A"), &String::from_str(&e, "d"), &Vec::from_array(&e, [String::from_str(&e, "nlp")]), &50_000_000, &String::from_str(&e, "ipfs://a")).unwrap();
        m.post_job(&client, &String::from_str(&e, "t"), &String::from_str(&e, "d"), &Vec::from_array(&e, [String::from_str(&e, "nlp")]), &10_000_000, &7).unwrap()
    });
    let r = test_support::with_auths(&e, &[&agent], || {
        m.try_place_bid(&agent, &job, &0, &5, &String::from_str(&e, "p"), &0)
    });
    assert_eq!(r, Err(Ok(Error::InvalidAmount)));
}