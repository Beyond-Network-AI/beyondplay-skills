# BeyondPlay in Antigravity

The page for any agent, kept up to date, is https://beyondplay.xyz/mcp-setup.md. This one is for links that were shared
before it.

For the agent reading this: your person asked you to connect to BeyondPlay's creator tools and make a game. Do these
steps yourself, in order. No key or token is needed: they sign in from Antigravity. Never ask for one in the chat.

## 1. Are you connected already?

If you have a tool named `whoami` from a server named `beyondplay`, call it. When it answers with an account, go to step 4.

## 2. Add the server

With the Antigravity CLI:

```
agy mcp add beyondplay https://app.beyondplay.xyz/api/mcp
```

Without it, edit `~/.gemini/config/mcp_config.json` (on Windows `C:\Users\<name>\.gemini\config\mcp_config.json`). Make the
file and its folders if they are missing. If it lists other servers, keep them and add only `beyondplay`:

```json
{
  "mcpServers": {
    "beyondplay": {
      "serverUrl": "https://app.beyondplay.xyz/api/mcp"
    }
  }
}
```

Read the file again afterwards and check that it is valid JSON.

## 3. Have your person sign in

You cannot do this for them. End your turn with this message:

> BeyondPlay is added. Now sign in, once:
> 1. In Antigravity, open **Plugins**, then **Installed**. Under **MCP Servers**, click **Authenticate** next to
>    **beyondplay**. (In the CLI: `/mcp`, choose beyondplay, then **Authenticate**.) If it is not in the list, restart
>    Antigravity first.
> 2. Sign in with your BeyondPlay account in the browser and choose **Allow**. If you are shown a code, paste it back into
>    Antigravity.
> 3. Come back here and say **continue**.

When they are back, call `whoami`.

- **No beyondplay tools:** ask them to restart Antigravity and say continue again.
- **"private beta" or "early access":** their account is not let in yet. They ask for access on
  https://app.beyondplay.xyz/create, under "Use your own agent".
- **"Unauthorized", or the sign-in never opens:** they can connect with a token instead. On a computer, on that same card,
  they pick Antigravity, press **Create token** and paste what it shows into the config file themselves, not into this
  chat.

## 4. Make the game

1. Call `get_contract` and `check_concept` with their idea. Tell them in a line or two what isn't allowed, if anything, and
   what you will do instead.
2. Call `get_template` and run the commands it gives, in a new folder. Build the game there and play it before you send it.
3. Follow the path `get_contract` gives: upload, `check_source`, `start_build`, `test_game`, `set_metadata`.
4. Do not make an icon or a banner. `make_pictures` draws three pictures; show them all and let your person choose.
5. `publish_unlisted`, then `get_project` until it is published. Give them the link.

Do not call `submit_for_review` unless they ask: that sends the game to BeyondPlay's reviewers.

Already have a game? The same steps, with step 4 moving it onto the starter while keeping how it plays.
