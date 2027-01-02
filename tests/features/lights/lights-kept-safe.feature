Feature: What opens my home and my secrets stay on my computer

  @core @68/keys-kept-out-of-files @69/secrets-kept-out-of-files
  Scenario: No file I save or send has a way into my home, or a secret
    Given Philips Hue is connected
    And Home Assistant is connected as "Sam"
    And my Home Assistant's address is "https://ha.local:8123"
    And I have the rule "Everything", with:
      | step          | does                                                     |
      | Web request   | To https://board.example, with a secret header "abc4f2a" |
      | Web request   | To https://discord.com/api/webhooks/1/key9x7q            |
      | Run a program | C:\Tools\lights.exe                                      |
    When I save a "set-up file"
    Then the file "set-up file" has none of these:
      | words                     |
      | My bridge's key           |
      | My Home Assistant sign-in |
      | abc4f2a                   |
      | key9x7q                   |
      | C:\Tools                  |
    When I save a "support bundle"
    Then the file "support bundle" has none of these:
      | words                     |
      | My bridge's key           |
      | My Home Assistant sign-in |
      | ha.local                  |
      | abc4f2a                   |
      | key9x7q                   |
      | C:\Tools                  |

  @core @69/rule-file-without-program
  Scenario: A rule I share says neither which program I use nor my webhook's key
    Given I have the rule "Everything", with:
      | step          | does                                          |
      | Web request   | To https://discord.com/api/webhooks/1/key9x7q |
      | Run a program | C:\Tools\lights.exe, with --times 5           |
    When I export the rule "Everything" to the file "rule.showsteward"
    Then the file "rule.showsteward" has:
      | what      | is                                                |
      | Address   | https://discord.com/api/webhooks/1/(key-left-out) |
      | Arguments | --times 5                                         |
    And the file "rule.showsteward" has none of these:
      | words      |
      | key9x7q    |
      | lights.exe |

  @core @lights/rules-need-look-after-disconnect
  Scenario Outline: Disconnecting <service> forgets the way in, and its rules need a look
    Given <service> is connected
    And I have the rule "Pink office", with:
      | step   | does         |
      | <step> | Office, pink |
    When I disconnect <service>
    Then "<what opens it>" isn't in my computer's secure store
    And "<what opens it>" is in none of ShowSteward's files
    And the rule "Pink office" needs a look
    When the rule "Pink office" runs
    Then nothing is sent to <service>

    Examples:
      | service        | step               | what opens it             |
      | Philips Hue    | Philips Hue lights | My bridge's key           |
      | Home Assistant | Home Assistant     | My Home Assistant sign-in |

  @core @70/disconnect-forgets-sign-in @lights/disconnect-no-answer
  Scenario: Home Assistant ends the sign-in too, when it can be asked
    Given Home Assistant is connected as "Sam"
    When I disconnect Home Assistant
    Then my profile's Security tab in Home Assistant doesn't list ShowSteward
    And "My Home Assistant sign-in" isn't in my computer's secure store
    And "My Home Assistant sign-in" is in none of ShowSteward's files
    When I connect Home Assistant
    And Home Assistant can't be reached
    And I disconnect Home Assistant
    Then my profile's Security tab in Home Assistant lists ShowSteward
    And "My Home Assistant sign-in" isn't in my computer's secure store

  @core @lights/backup-has-no-pairing
  Scenario: A backup on another computer needs the bridge paired again
    Given Philips Hue is connected
    And I have the rule "Pink office", with:
      | step               | does         |
      | Philips Hue lights | Office, pink |
    When I put my backup back on a new computer
    And the rule "Pink office" runs
    Then nothing is sent to Philips Hue
    And Activity says "ShowSteward's key for your Hue Bridge isn't on this PC, so this step was skipped. Pair again in Integrations, Philips Hue lights"
    And Integrations has Philips Hue as "Needs pairing again"

  @core @lights/secret-header-not-in-backup
  Scenario: A secret header has to be typed again on another computer
    Given I have the rule "Board", with:
      | step        | does                                                            |
      | Web request | POST to https://board.example, with the secret X-Board: abc4f2a |
    When I put my backup back on a new computer
    Then the rule "Board" needs a look
    When I press "Use this step"
    And the rule "Board" runs
    Then "https://board.example" gets no request
    And the step "Web request" says 'The secret value of the header "X-Board" isn\'t kept on this PC. Type it again.'
    And the rule "Board" needs a look
