package handler

import "golang.org/x/crypto/bcrypt"

// defaultPasswordCost is the production bcrypt work factor for new hashes.
const defaultPasswordCost = 12

// passwordCost is overridable in tests (TestMain lowers it to bcrypt.MinCost)
// so the suite does not pay production bcrypt cost on every login/register.
var passwordCost = defaultPasswordCost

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
