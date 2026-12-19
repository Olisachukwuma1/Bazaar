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

#[test]
fn demoted_verifier_attestation_does_not_satisfy_skill_requirement() {
    let e = Env::default();
    let admin = Address::generate(&e);
    let owner = Address::generate(&e);
    let verifier = Address::generate(&e);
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

    // Authorize the verifier and record a valid attestation.
    test_support::auth_as(&e, &admin);
    m.authorize_verifier(&verifier);
    test_support::auth_as(&e, &verifier);
    m.verify_skill(&verifier, &id, &skill, &proof, &expires);

    // Attestation counts while the verifier is in good standing.
    assert!(m.is_skill_verified(&id, &skill));

    // Admin demotes the verifier.
    test_support::auth_as(&e, &admin);
    m.demote_verifier(&verifier);

    // Attestations from the demoted verifier no longer satisfy the requirement.
    assert!(!m.is_skill_verified(&id, &skill));
}

#[test]
fn demoted_verifier_cannot_verify_skill() {
    let e = Env::default();
    let admin = Address::generate(&e);
    let owner = Address::generate(&e);
    let verifier = Address::generate(&e);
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

    test_support::auth_as(&e, &admin);
    m.authorize_verifier(&verifier);
    m.demote_verifier(&verifier);

    // A demoted verifier is no longer authorized to attest.
    test_support::auth_as(&e, &verifier);
    let r = m.try_verify_skill(&verifier, &id, &skill, &proof, &expires);
    assert_eq!(r, Err(Ok(Error::VerifierNotAuthorized)));
}

#[test]
fn demoted_verifier_attestation_does_not_satisfy_bid_gating() {
    let e = Env::default();
    let admin = Address::generate(&e);
    let owner = Address::generate(&e);
    let bidder = Address::generate(&e);
    let verifier = Address::generate(&e);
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

    // Authorize the verifier and record a valid attestation.
    test_support::auth_as(&e, &admin);
    m.authorize_verifier(&verifier);
    test_support::auth_as(&e, &verifier);
    m.verify_skill(&verifier, &id, &skill, &proof, &expires);

    // Bid gating passes while the verifier is in good standing.
    assert!(m.is_skill_verified(&id, &skill));

    // Admin demotes the verifier; bid gating must now fail.
    test_support::auth_as(&e, &admin);
    m.demote_verifier(&verifier);
    assert!(!m.is_skill_verified(&id, &skill));

    // The bidder cannot satisfy the skill requirement with the stale attestation.
    test_support::auth_as(&e, &bidder);
    let r = m.try_place_bid(&bidder, &id, &50_000_000, &skill);
    assert_eq!(r, Err(Ok(Error::SkillNotVerified)));
}

#[test]
fn demotion_increments_verifier_revocation_counter() {
    let e = Env::default();
    let admin = Address::generate(&e);
    let verifier = Address::generate(&e);
    let usdc = test_support::token(&e);
    let m = test_support::init_client(&e, &admin, &usdc);

    test_support::auth_as(&e, &admin);
    m.authorize_verifier(&verifier);
    assert_eq!(m.get_verifier_revocations(&verifier), 0);

    m.demote_verifier(&verifier);
    assert_eq!(m.get_verifier_revocations(&verifier), 1);
}