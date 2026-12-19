//! #144: Negative-path tests for `initialize`.

#![cfg(test)]

use super::{test_support, AiAgentMarketplace, AiAgentMarketplaceClient, DataKey, Error};
use soroban_sdk::{testutils::Address as _, Address, Env, Vec};

#[test]
fn initialize_already_initialized_unchanged() {
    let e = Env::default();
    let admin = Address::generate(&e);
    let usdc = test_support::token(&e);
    let market = test_support::init_client(&e, &admin, &usdc);
    let before = market.get_config().platform_fee_bps;
    let result = test_support::with_auth(&e, &admin, || {
        market.try_initialize(
            &admin,
            &usdc,
            &200,
            &10_000_000,
            &30,
            &7,
            &admin,
            &admin,
            &0,
            &200,
            &30,
            &Vec::new(&e),
            &false,
        )
    });
    assert_eq!(result, Err(Ok(Error::AlreadyInitialized)));
    assert_eq!(market.get_config().platform_fee_bps, before);
}

#[test]
fn initialize_invalid_config_leaves_uninitialized() {
    let e = Env::default();
    let admin = Address::generate(&e);
    let usdc = test_support::token(&e);
    let id = e.register_contract(None, AiAgentMarketplace);
    let client = AiAgentMarketplaceClient::new(&e, &id);
    let result = test_support::with_auth(&e, &admin, || {
        client.try_initialize(
            &admin,
            &usdc,
            &10_001,
            &10_000_000,
            &30,
            &7,
            &admin,
            &admin,
            &0,
            &200,
            &30,
            &Vec::new(&e),
            &false,
        )
    });
    assert_eq!(result, Err(Ok(Error::InvalidConfig)));
    assert!(!e.storage().instance().has(&DataKey::Config));
}

#[test]
fn initialize_fails_without_admin_auth() {
    let e = Env::default();
    let admin = Address::generate(&e);
    let usdc = test_support::token(&e);
    let id = e.register_contract(None, AiAgentMarketplace);
    let client = AiAgentMarketplaceClient::new(&e, &id);
    let result = test_support::without_auth(&e, || {
        client.try_initialize(
            &admin,
            &usdc,
            &200,
            &10_000_000,
            &30,
            &7,
            &admin,
            &admin,
            &0,
            &200,
            &30,
            &Vec::new(&e),
            &false,
        )
    });
    assert!(result.is_err());
    assert!(!e.storage().instance().has(&DataKey::Config));
}

#[test]
fn initialize_fails_with_wrong_signer() {
    let e = Env::default();
    let admin = Address::generate(&e);
    let attacker = Address::generate(&e);
    let usdc = test_support::token(&e);
    let id = e.register_contract(None, AiAgentMarketplace);
    let client = AiAgentMarketplaceClient::new(&e, &id);
    let result = test_support::with_auth(&e, &attacker, || {
        client.try_initialize(
            &admin,
            &usdc,
            &200,
            &10_000_000,
            &30,
            &7,
            &admin,
            &admin,
            &0,
            &200,
            &30,
            &Vec::new(&e),
            &false,
        )
    });
    assert!(result.is_err());
    assert!(!e.storage().instance().has(&DataKey::Config));
}