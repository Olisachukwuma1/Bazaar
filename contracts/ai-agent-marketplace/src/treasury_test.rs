#![cfg(test)]
use super::{AiAgentMarketplace, AiAgentMarketplaceClient, Error};
use soroban_sdk::{testutils::Address as _, Address, Env, Vec};
#[test]
fn fee_above_cap_rejected() {
    let e = Env::default();
    e.mock_all_auths();
    let admin = Address::generate(&e);
    let usdc = {
        let issuer = Address::generate(&e);
        e.register_stellar_asset_contract_v2(issuer).address()
    };
    let id = e.register_contract(None, AiAgentMarketplace);
    let c = AiAgentMarketplaceClient::new(&e, &id);
    c.initialize(admin.clone(), usdc.clone(), 100, 10_000_000, 30, 7, admin.clone(), admin.clone(), 0, 200, 30, Vec::new(&e), false).unwrap();
    let r = c.try_update_config(&admin, &Some(501u32), &None, &None, &None, &None, &None, &None, &None, &None, &None, &None, &None, &None);
    assert_eq!(r, Err(Ok(Error::InvalidConfig)));
}

#[test]
fn zero_amount_treasury_and_fee_edge_cases() {
    let e = Env::default();
    e.mock_all_auths();
    let admin = Address::generate(&e);
    let usdc = {
        let issuer = Address::generate(&e);
        e.register_stellar_asset_contract_v2(issuer).address()
    };
    let id = e.register_contract(None, AiAgentMarketplace);
    let c = AiAgentMarketplaceClient::new(&e, &id);
    c.initialize(admin.clone(), usdc.clone(), 100, 10_000_000, 30, 7, admin.clone(), admin.clone(), 0, 200, 30, Vec::new(&e), false).unwrap();

    // Zero fee is rejected where a positive value is required.
    let r = c.try_update_config(&admin, &Some(0u32), &None, &None, &None, &None, &None, &None, &None, &None, &None, &None, &None, &None);
    assert_eq!(r, Err(Ok(Error::InvalidConfig)));

    // Zero treasury amount is rejected where a positive value is required.
    let r = c.try_withdraw_treasury(&admin, &0i128, &admin);
    assert!(r.is_err());

    // Zero-amount deposit/transfer paths must not silently succeed.
    let r = c.try_deposit(&admin, &0i128);
    assert!(r.is_err());
}