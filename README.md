# 🚀 Uncapped Friend Requests Fixed Version (Roblox)
A modified browser extension designed to fix specific issues with Roblox friend request limits. This project is a refactored version of the [original source code](https://github.com/andreyondemand/uncapped-friend-requests-roblox). with less than MB of size

## 🛡️ Privacy & Data
Your privacy is important. This extension:
* **Does not** collect any personal or non-personal data.
* **Does not** transmit information to external servers.
* **Does** Operate entirely within your local browser environment.

## 🛠️ Development Setup

### Prerequisites
Before you begin, ensure that you have [Git](https://git-scm.com/) installed on your local machine.

### 1. Clone the Repository
First, clone this repository to your local machine:
```sh
git clone https://github.com/MrAndiGamesDev/uncapped-friend-requests-fixed-version.git
cd uncapped-friend-requests-fixed-version
```

### 2. Install these packages
Second, Install these required packages to your local machine:
```sh
cargo install wasm-pack
cargo new extension --lib
cargo add wasm-bindgen
wasm-pack build --target web
```