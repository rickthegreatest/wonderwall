# Security

Found a hole? Please use [private reporting](https://github.com/rickthegreatest/wonderwall/security/advisories/new), not a public issue.

What Wonderwall promises:

- **Without `login`**, a table is as secret as its link. Whoever has the link is in.
- **With `login`**, every page with content, every live line and every export needs a signed-in person. Switching somebody off closes their screen at once.
- **The AI cannot touch the computer it runs on.** Claude Code and opencode run with every tool off, in an empty folder, without your secrets. Models behind an API have no computer to touch. An agent you name yourself is refused everything it asks for and stopped at its first tool call, but what it does before it asks is up to that agent.
- **The address of a plan (`/b/...`) is a key.** Whoever has it can read that plan and run its clock, nothing else.

Good to know: a signed-in Claude Code always knows the email address of its owner. Wonderwall tells it to keep that private and drops every line that contains it, but somebody at the table could try to get it out in a creative way. For a company, use a model behind an API instead: it knows nothing about you.
