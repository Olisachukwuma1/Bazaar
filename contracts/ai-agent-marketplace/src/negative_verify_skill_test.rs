#![cfg(test)]
use super::{test_support, Error};
use soroban_sdk::{testutils::Address as _, Address, Env, String, Vec};

#[test]
fn verify_skill_unauthorized_verifier() {
    let e = Env::default();
    let admin = Address::generate(&e);
    let owner = Address::generate(&e);
    let bad = Address::generate(&e);
    let usdc = test_support::token(&e);
    let m = test_support::init_client(&e, &admin, &usdc);
    let id = m
        .register_agent(
            &owner,
            &String::from_str(&e, "A"),
            &String::from_str(&e, "d"),
            &Vec::from_array(&e, [String::from_str(&e, "nlp")]),
            &50_000_000,
            &String::from_str(&e, "ipfs://a"),
        )
        .unwrap();

    let skill = String::from_str(&e, "nlp");
    let proof = String::from_str(&e, "ipfs://p");
    let expires = e.ledger().timestamp() + 86400;

    // Absent signer: no auths mocked, so the call must fail.
    let r = m.try_verify_skill(&bad, &id, &skill, &proof, &expires);
    assert_eq!(r, Err(Ok(Error::VerifierNotAuthorized)));

    // Different address signs: only the wrong signer authorises the call.
    test_support::auth_as(&e, &owner);
    let r = m.try_verify_skill(&bad, &id, &skill, &proof, &expires);
    assert_eq!(r, Err(Ok(Error::VerifierNotAuthorized)));
}