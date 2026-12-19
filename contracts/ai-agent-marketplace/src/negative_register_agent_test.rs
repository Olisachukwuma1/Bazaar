//! #145: Negative-path tests for `register_agent`.

#![cfg(test)]

use super::{test_support, Error};
use soroban_sdk::{testutils::Address as _, Address, Env, String, Vec};

#[test]
fn register_agent_non_canonical_skill_rejected_when_taxonomy_enforced() {
    let e = Env::default();
    let admin = Address::generate(&e);
    let owner = Address::generate(&e);
    let usdc = test_support::token(&e);
    let market = test_support::init_client(&e, &admin, &usdc);
    test_support::with_auth(&e, &admin, || {
        market
            .add_canonical_skill(
                &admin,
                &String::from_str(&e, "rust"),
                &Vec::from_array(&e, [String::from_str(&e, "rustlang")]),
            )
            .unwrap();
        market.set_enforce_canonical_skills(&admin, &true).unwrap();
    });
    test_support::with_auth(&e, &owner, || {
        let result = market.try_register_agent(
            &owner,
            &String::from_str(&e, "A"),
            &String::from_str(&e, "d"),
            &Vec::from_array(&e, [String::from_str(&e, "python")]),
            &50_000_000,
            &String::from_str(&e, "ipfs://a"),
        );
        assert_eq!(result, Err(Ok(Error::InvalidSkill)));
    });
}

#[test]
fn register_agent_canonical_skill_and_alias_accepted_when_taxonomy_enforced() {
    let e = Env::default();
    let admin = Address::generate(&e);
    let owner = Address::generate(&e);
    let usdc = test_support::token(&e);
    let market = test_support::init_client(&e, &admin, &usdc);
    test_support::with_auth(&e, &admin, || {
        market
            .add_canonical_skill(
                &admin,
                &String::from_str(&e, "rust"),
                &Vec::from_array(&e, [String::from_str(&e, "rustlang")]),
            )
            .unwrap();
        market.set_enforce_canonical_skills(&admin, &true).unwrap();
    });
    test_support::with_auth(&e, &owner, || {
        market
            .register_agent(
                &owner,
                &String::from_str(&e, "A"),
                &String::from_str(&e, "d"),
                &Vec::from_array(
                    &e,
                    [
                        String::from_str(&e, "rust"),
                        String::from_str(&e, "rustlang"),
                    ],
                ),
                &50_000_000,
                &String::from_str(&e, "ipfs://a"),
            )
            .unwrap();
    });
}

#[test]
fn register_agent_duplicate_owner_rejected() {
    let e = Env::default();
    let admin = Address::generate(&e);
    let owner = Address::generate(&e);
    let usdc = test_support::token(&e);
    let market = test_support::init_client(&e, &admin, &usdc);
    let skills = Vec::from_array(&e, [String::from_str(&e, "nlp")]);
    test_support::with_auth(&e, &owner, || {
        market
            .register_agent(
                &owner,
                &String::from_str(&e, "A"),
                &String::from_str(&e, "d"),
                &skills,
                &50_000_000,
                &String::from_str(&e, "ipfs://a"),
            )
            .unwrap();
    });
    test_support::with_auth(&e, &owner, || {
        let again = market.try_register_agent(
            &owner,
            &String::from_str(&e, "B"),
            &String::from_str(&e, "d2"),
            &skills,
            &50_000_000,
            &String::from_str(&e, "ipfs://b"),
        );
        assert_eq!(again, Err(Ok(Error::AgentAlreadyExists)));
    });
}

#[test]
fn register_agent_invalid_budget_rejected() {
    let e = Env::default();
    let admin = Address::generate(&e);
    let owner = Address::generate(&e);
    let usdc = test_support::token(&e);
    let market = test_support::init_client(&e, &admin, &usdc);
    test_support::with_auth(&e, &owner, || {
        let result = market.try_register_agent(
            &owner,
            &String::from_str(&e, "A"),
            &String::from_str(&e, "d"),
            &Vec::from_array(&e, [String::from_str(&e, "nlp")]),
            &1,
            &String::from_str(&e, "ipfs://a"),
        );
        assert_eq!(result, Err(Ok(Error::InvalidBudget)));
    });
}

#[test]
fn register_agent_while_paused_rejected() {
    let e = Env::default();
    let admin = Address::generate(&e);
    let owner = Address::generate(&e);
    let usdc = test_support::token(&e);
    let market = test_support::init_client(&e, &admin, &usdc);
    test_support::with_auth(&e, &admin, || {
        market.set_paused(&admin, &true).unwrap();
    });
    test_support::with_auth(&e, &owner, || {
        let result = market.try_register_agent(
            &owner,
            &String::from_str(&e, "A"),
            &String::from_str(&e, "d"),
            &Vec::from_array(&e, [String::from_str(&e, "nlp")]),
            &50_000_000,
            &String::from_str(&e, "ipfs://a"),
        );
        assert_eq!(result, Err(Ok(Error::ContractPaused)));
    });
}

#[test]
fn register_agent_without_owner_auth_rejected() {
    let e = Env::default();
    let admin = Address::generate(&e);
    let owner = Address::generate(&e);
    let usdc = test_support::token(&e);
    let market = test_support::init_client(&e, &admin, &usdc);
    let result = market.try_register_agent(
        &owner,
        &String::from_str(&e, "A"),
        &String::from_str(&e, "d"),
        &Vec::from_array(&e, [String::from_str(&e, "nlp")]),
        &50_000_000,
        &String::from_str(&e, "ipfs://a"),
    );
    assert!(result.is_err());
}

#[test]
fn register_agent_with_wrong_signer_rejected() {
    let e = Env::default();
    let admin = Address::generate(&e);
    let owner = Address::generate(&e);
    let other = Address::generate(&e);
    let usdc = test_support::token(&e);
    let market = test_support::init_client(&e, &admin, &usdc);
    test_support::with_auth(&e, &other, || {
        let result = market.try_register_agent(
            &owner,
            &String::from_str(&e, "A"),
            &String::from_str(&e, "d"),
            &Vec::from_array(&e, [String::from_str(&e, "nlp")]),
            &50_000_000,
            &String::from_str(&e, "ipfs://a"),
        );
        assert!(result.is_err());
    });
}