Feature: Connect an AI assistant to ShowSteward

  @core @32a/allow-assistants @32a/remove-assistant
  Scenario: Assistants are off until I allow them, and one I remove never gets back in
    Given I have just installed ShowSteward
    When my assistant tries to connect
    Then my assistant isn't connected
    And "Allow assistants to connect" is off
    When I turn on "Allow assistants to connect"
    And I connect the assistants "Claude Code" and "Codex"
    Then the assistants "Claude Code" and "Codex" are connected
    When I turn off "Allow assistants to connect"
    Then the assistants "Claude Code" and "Codex" aren't connected
    And my assistants are:
      | name         |
      | My assistant |
      | Claude Code  |
      | Codex        |
    When I turn on "Allow assistants to connect"
    Then the assistants "Claude Code" and "Codex" are connected
    When I delete the assistant "Codex"
    Then the assistant "Codex" can't do anything in ShowSteward

  @core @looks/connected-with-its-key
  Scenario Outline: Only an assistant with a key I made gets in
    Given "Allow assistants to connect" is on
    When an assistant tries to connect with "<a key>"
    Then my assistant <is it> connected

    Examples:
      | a key                             | is it |
      | the key I made for it             | is    |
      | a made-up key                     | isn't |
      | no key                            | isn't |
      | the key of an assistant I removed | isn't |

  @screen @32a/connect-claude-code @32a/ten-apps-to-connect
  Scenario: Let assistants connect, and get the line that connects Claude Code
    Given "Allow assistants to connect" is off
    And I am on the AI assistants page
    When I press "Connect an assistant"
    Then the page says "Assistants cannot connect yet"
    And I can press:
      | button                   |
      | Claude Desktop           |
      | Claude Code              |
      | Codex                    |
      | Gemini CLI               |
      | VS Code (Copilot)        |
      | Devin Desktop (Windsurf) |
      | LM Studio                |
      | Zed                      |
      | ChatGPT                  |
      | Another assistant        |
    When I press the key "Escape"
    Then I am told "No assistant was connected"
    And I have no assistants
    When I turn on "Allow assistants to connect"
    Then I am told "Assistants can connect"
    And I am told "Only from this computer, and only with a key you made here."
    When I press "Connect an assistant"
    And I choose "Claude Code"
    Then "Setup line" has the key hidden
    When I press "Copy"
    Then I am told "Copied"
    And I am told "It holds this assistant's key: paste it only into your assistant."
    And I have copied the whole line, with the real key in it

  @screen @looks/codex-has-its-own-line @looks/chatgpt-cant-connect
  Scenario: Codex has a line of its own, and ChatGPT can't connect yet
    Given I open "Connect an assistant"
    When I choose "Codex"
    Then "Setup line" says "codex mcp add"
    And "Look" is on
    And "Set up" is on
    And "Control the stream" is off
    When I choose "ChatGPT"
    Then the page says "ChatGPT can’t use ShowSteward yet: it connects only to servers on the internet, not to programs on this computer."
    And the page doesn't say "Setup line"

  @core @looks/add-to-an-assistants-settings
  Scenario Outline: ShowSteward adds itself to an assistant's settings, and never spoils them
    Given the settings file of "<app>" has "<what>"
    When I press "Add to <app>"
    Then I am told "<words>"
    And the settings file of "<app>" has "<then>"

    Examples:
      | app            | what                       | then                                 | words                                                                                                                   |
      | Claude Desktop | other tools                | the same other tools and ShowSteward | Added to Claude Desktop. Restart Claude to finish.                                                                      |
      | VS Code        | other tools                | the same other tools and ShowSteward | Added to Copilot’s settings. In VS Code, run “MCP: List Servers” and start ShowSteward.                                 |
      | Devin Desktop  | other tools                | the same other tools and ShowSteward | Added to Devin Desktop. Refresh its MCP list to finish.                                                                 |
      | Claude Desktop | comments between its lines | comments between its lines           | Claude Desktop’s settings file is not plain JSON, so ShowSteward left it alone. Copy the setup line and add it by hand. |

  @by-hand @to-build @32a/showsteward-in-its-tools
  Scenario: ShowSteward is in my assistant's list of tools
    Given I ran the copied line for Claude Code, or added ShowSteward to Claude Desktop and restarted it
    When I look at the assistant's list of tools
    Then ShowSteward is there
