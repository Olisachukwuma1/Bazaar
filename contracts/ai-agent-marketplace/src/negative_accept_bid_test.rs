#![cfg(test)]
use super::{test_support, Error};
use soroban_sdk::{testutils::Address as _, Address, Env, String, Vec};
#[test]
fn accept_bid_not_pending_rejected() {
    let e = Env::default();
    e.mock_all_auths();
    let admin = Address::generate(&e);
    let client = Address::generate(&e);
    let agent = Address::generate(&e);
    let usdc = test_support::token(&e);
    let m = test_support::init_client(&e, &admin, &usdc);
    m.register_agent(&agent, &String::from_str(&e, "A"), &String::from_str(&e, "d"), &Vec::from_array(&e, [String::from_str(&e, "nlp")]), &50_000_000, &String::from_str(&e, "ipfs://a")).unwrap();
    let job = m.post_job(&client, &String::from_str(&e, "t"), &String::from_str(&e, "d"), &Vec::from_array(&e, [String::from_str(&e, "nlp")]), &10_000_000, &7).unwrap();
    let bid = m.place_bid(&agent, &job, &8_000_000, &5, &String::from_str(&e, "p"), &0).unwrap();
    m.withdraw_bid(&agent, &job, &bid).unwrap();
    let r = m.try_accept_bid(&client, &job, &bid);
    assert_eq!(r, Err(Ok(Error::BidNotPending)));
}

#[test]
fn accept_bid_requires_client_auth() {
    let e = Env::default();
    let admin = Address::generate(&e);
    let client = Address::generate(&e);
    let agent = Address::generate(&e);
    let usdc = test_support::token(&e);
    let m = test_support::init_client(&e, &admin, &usdc);
    test_support::with_auth(&e, &admin, || {
        m.register_agent(&agent, &String::from_str(&e, "A"), &String::from_str(&e, "d"), &Vec::from_array(&e, [String::from_str(&e, "nlp")]), &50_000_000, &String::from_str(&e, "ipfs://a")).unwrap();
    });
    let job = test_support::with_auth(&e, &client, || {
        m.post_job(&client, &String::from_str(&e, "t"), &String::from_str(&e, "d"), &Vec::from_array(&e, [String::from_str(&e, "nlp")]), &10_000_000, &7).unwrap()
    });
    let bid = test_support::with_auth(&e, &agent, || {
        m.place_bid(&agent, &job, &8_000_000, &5, &String::from_str(&e, "p"), &0).unwrap()
    });

    // Right signer absent: no auth mocked at all.
    let r = m.try_accept_bid(&client, &job, &bid);
    assert!(r.is_err(), "accept_bid must fail when client signer is absent");

    // Different address signs instead of the client.
    let other = Address::generate(&e);
    let r = test_support::with_auth(&e, &other, || m.try_accept_bid(&client, &job, &bid));
    assert!(r.is_err(), "accept_bid must fail when a different address signs");
}