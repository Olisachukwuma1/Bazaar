#![cfg(test)]
use super::{test_support, Error};
use soroban_sdk::{testutils::Address as _, Address, Env, String, Vec};

#[test]
fn withdraw_bid_unauthorized() {
    let e = Env::default();
    let admin = Address::generate(&e);
    let client = Address::generate(&e);
    let agent = Address::generate(&e);
    let other = Address::generate(&e);
    let usdc = test_support::token(&e);
    let m = test_support::init_client(&e, &admin, &usdc);

    test_support::with_auth(&e, &agent, || {
        m.register_agent(
            &agent,
            &String::from_str(&e, "A"),
            &String::from_str(&e, "d"),
            &Vec::from_array(&e, [String::from_str(&e, "nlp")]),
            &50_000_000,
            &String::from_str(&e, "ipfs://a"),
        )
        .unwrap();
    });

    test_support::with_auth(&e, &client, || {
        m.post_job(
            &client,
            &String::from_str(&e, "t"),
            &String::from_str(&e, "d"),
            &Vec::from_array(&e, [String::from_str(&e, "nlp")]),
            &10_000_000,
            &7,
        )
        .unwrap();
    });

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

    let bid = test_support::with_auth(&e, &agent, || {
        m.place_bid(
            &agent,
            &job,
            &8_000_000,
            &5,
            &String::from_str(&e, "p"),
            &0,
        )
        .unwrap()
    });

    // Agent signer absent: no auth mocked at all.
    let r = m.try_withdraw_bid(&agent, &job, &bid);
    assert_eq!(r, Err(Ok(Error::Unauthorized)));

    // Different address signs instead of the agent.
    let r = test_support::with_auth(&e, &other, || m.try_withdraw_bid(&other, &job, &bid));
    assert_eq!(r, Err(Ok(Error::Unauthorized)));
}