package handler

import "golang.org/x/crypto/bcrypt"

// passwordCost is the bcrypt work factor for newly generated password hashes.
const passwordCost = 12

// hashPassword hashes a plaintext password with the current bcrypt cost.
func hashPassword(pw string) (string, error) {
	hash, err := bcrypt.GenerateFromPassword([]byte(pw), passwordCost)
	if err != nil {
		return "", err
	}
	return string(hash), nil
}

// needsRehash reports whether an existing bcrypt hash was generated with a
// cost below passwordCost and therefore should be upgraded after a successful
// login. Unparseable hashes are left alone.
func needsRehash(hash string) bool {
	cost, err := bcrypt.Cost([]byte(hash))
	if err != nil {
		return false
	}
	return cost < passwordCost
}
