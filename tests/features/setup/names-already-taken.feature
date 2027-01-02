Feature: When something I bring across has a name I already use

  @screen @9i/firebot-name-clashes @setup/for-all-of-them @setup/new-name-checked @setup/replace-all-spares-built-ins
  Scenario: Each name is one row with a choice, and one press chooses for all
    Given I have the command "!lurk"
    And I have the command "!hype"
    And I have the counter "Deaths"
    And Firebot has:
      | what    | name   | is                   |
      | command | !hype  | replies "LET'S GOOO" |
      | command | !clip  | replies "Clipped"    |
      | counter | Deaths | 340                  |
    When I come to the names for Firebot
    Then the page says "Three names are already taken"
    And the names are on:
      | name   | choice       |
      | !hype  | Keep both    |
      | !clip  | Leave it out |
      | Deaths | Keep both    |
    And each name says what mine does, what Firebot's does, and has "Leave it out"
    And Firebot's "!hype" becomes "!hype2"
    When I name Firebot's "!hype" "!lurk"
    Then the page says "That name is used by !lurk."
    And I can't press "Bring it all across"
    When I name Firebot's "!hype" "!hype time"
    Then the page says "Use one word of letters, numbers or _."
    When I name Firebot's "!hype" "!"
    Then the page says "Give it a name."
    When I press "Replace mine" on "For all of them:"
    Then the names are on:
      | name   | choice       |
      | !hype  | Replace mine |
      | !clip  | Leave it out |
      | Deaths | Replace mine |

  @core @setup/replace-my-command @setup/only-loses-the-word @setup/rule-keeps-its-other-starts @setup/replace-says-what-happens
  Scenario: Firebot's commands take the place of mine
    Given I have the command "!hype", with:
      | what          | is             |
      | Reply in chat | mine           |
      | Also works as | !party         |
      | Hotkey        | Ctrl + Shift + H |
      | Animation     | Hype burst     |
    And I have the command "!socials", with:
      | what          | is       |
      | Also works as | !twitter |
    And I have the rule "Take a break", with:
      | what    | is                    |
      | Trigger | Someone types !brb    |
      | Trigger | An ad break starts    |
    And I have the rule "Back soon", with:
      | what    | is                    |
      | Trigger | Someone types !back   |
      | Step    | Wait 10 seconds       |
    And Firebot has:
      | what    | name     | is                    |
      | command | !hype    | replies "LET'S GOOO"  |
      | command | !twitter | replies "Firebot's"   |
      | command | !brb     | replies "Firebot's"   |
      | command | !back    | replies "Firebot's"   |
    When ShowSteward reads Firebot
    Then the check says, for "Replace mine":
      | name     | says                                                                                                                                       |
      | !hype    | Your !hype takes Firebot's reply and settings in place of its own. It keeps its animation, other names (!party), hotkeys and deck buttons. |
      | !twitter | Your !socials stays, but no longer answers to !twitter.                                                                                    |
    When I bring everything across from Firebot, with:
      | name            | choice       |
      | For all of them | Replace mine |
    Then the command "!hype" has:
      | what          | is               |
      | Reply in chat | LET'S GOOO       |
      | Also works as | !party           |
      | Hotkey        | Ctrl + Shift + H |
      | Animation     | Hype burst       |
    And the command "!socials" has:
      | what          | is   |
      | Also works as | none |
    And these commands say "Firebot's" in chat:
      | name     |
      | !twitter |
      | !brb     |
      | !back    |
    And the rule "Take a break" has:
      | what    | is                 |
      | On      | yes                |
      | Trigger | An ad break starts |
    And the rule "Back soon" has:
      | what | is              |
      | On   | no              |
      | Step | Wait 10 seconds |

  @core @setup/replace-my-counter @setup/replace-my-timed-message
  Scenario: Firebot's counter and timed messages take the place of mine
    Given I have the counter "Deaths", with:
      | what           | is               |
      | Count          | 12               |
      | Command        | !deaths          |
      | Hotkey         | Ctrl + Shift + D |
      | Show on stream | on               |
    And I have these timed messages:
      | name    | does                                |
      | Socials | posts "Mine"                        |
      | Breaks  | posts "Mine", and switches scene    |
    And Firebot has:
      | what          | name    | is                             |
      | counter       | Deaths  | 340                            |
      | timed message | Socials | "Firebot's", every 45 minutes  |
      | timed message | Breaks  | "Firebot's", every 45 minutes  |
    When ShowSteward reads Firebot
    Then the check says, for "Replace mine":
      | name   | says                                                                      |
      | Deaths | Keeps your command, hotkey and place on stream; the count becomes 340.    |
    When I bring everything across from Firebot, with:
      | name            | choice       |
      | For all of them | Replace mine |
    Then the counter "Deaths" has:
      | what           | is               |
      | Count          | 340              |
      | Command        | !deaths          |
      | Hotkey         | Ctrl + Shift + D |
      | Show on stream | on               |
    And my timed messages are:
      | name    | does                             | posts every | switched |
      | Socials | posts "Firebot's"                | 45          | on       |
      | Breaks  | posts "Mine", and switches scene |             | off      |
      | Breaks  | posts "Firebot's"                | 45          | on       |

  @core @setup/clash-with-a-built-in @setup/use-firebots-built-in @setup/take-out-built-in-back
  Scenario: The name is one of ShowSteward's own commands
    Given Firebot has:
      | what    | name   | is                  |
      | command | !clip  | replies "Firebot's" |
      | command | !title | replies "Firebot's" |
    When ShowSteward reads Firebot
    Then the names start on:
      | name   | choice       |
      | !clip  | Leave it out |
      | !title | Keep both    |
    When I bring everything across from Firebot, with:
      | name  | choice        |
      | !clip | Use Firebot's |
    And Kettle_Kat says "!clip" in chat
    Then ShowSteward says "Firebot's" in chat
    And ShowSteward's own "!clip" is off
    When I take it all out again
    Then ShowSteward's own "!clip" is on
