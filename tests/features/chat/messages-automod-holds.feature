Feature: Messages AutoMod holds back

  Background:
    Given I am signed in to Twitch

  @core @6b/allow-and-deny @chat/held-stays-off-stream
  Scenario: A held message waits for me, off stream, until I allow or deny it
    Given on stream, "Chat" is showing
    And I have the command "!discord"
    When AutoMod holds "!discord" from Kettle_Kat
    And 500 messages are said in chat
    Then Kettle_Kat's message is marked "held"
    And nothing is said in chat
    When I press "Deny" on Kettle_Kat's message
    Then Twitch is sent "Deny" 1 time
    And Kettle_Kat's message is marked "denied by me"
    And the Chat panel doesn't say "!discord"
    When AutoMod holds "that boss is evil" from Rookwood
    Then Rookwood's message is marked "held"
    And viewers don't see "that boss is evil"
    When I press "Allow" on Rookwood's message
    Then Twitch is sent "Allow" 1 time
    And my chat ends with:
      | who      | says              | marked        |
      | Rookwood | that boss is evil | allowed by me |

  @core @chat/no-second-answer @chat/let-through-automod-is-not-caught
  Scenario: What a moderator let through is not caught again, or answered again
    Given "Links" is on
    When AutoMod holds "imgur.com/a" from Kettle_Kat
    And ModMina chooses "Allow" for Kettle_Kat on Twitch
    Then Kettle_Kat's message stays in chat
    When I press "Allow" on Kettle_Kat's message
    Then I am told "That message was already allowed."
    And Twitch isn't sent "Allow"

  @screen @6b/held-message-in-place @6b/held-count-and-keys
  Scenario: Held messages say why they wait, and one key answers each
    Given AutoMod held "that boss is evil" from Kettle_Kat, because of "Bullying"
    And AutoMod held "the ending is sad" from Rookwood, because of "your blocked term, the ending"
    When I open the dashboard
    Then my chat ends with:
      | who        | says              | marked                                         |
      | Kettle_Kat | that boss is evil | dimmed on amber: Held by AutoMod · Bullying             |
      | Rookwood   | the ending is sad | dimmed on amber: Held by your blocked term "the ending" |
    When I press "2 held"
    Then the keyboard is on Kettle_Kat's message
    When I press the key "Enter"
    Then the menu has:
      | choice                   |
      | Allow (A)                |
      | Deny (D)                 |
      | View profile             |
      | Show only their messages |
      | Timeout: 1m, 10m, 1h     |
      | Ban…                     |
    When I press the key "Escape"
    And I press the key "A"
    Then Kettle_Kat's message says "allowed by you"
    And the Chat panel says "1 held"
    When I press "1 held"
    And I press the key "D"
    Then the Chat panel says "You denied a message from Rookwood."
    And the page doesn't say "1 held"

  @screen @chat/show-what-i-denied @chat/held-leaves-my-typing-alone
  Scenario: A held message leaves my typing alone, and I can still read what I denied
    Given AutoMod held "that boss is evil" from Kettle_Kat
    And I have the dashboard open
    When I type "back soon" in "Send a message"
    And AutoMod holds "the ending is sad" from Rookwood
    Then "Send a message" has the words "back soon"
    And the keyboard is on "Send a message"
    And I can press "Allow"
    When I press "Deny" on Kettle_Kat's message
    Then the Chat panel says "You denied a message from Kettle_Kat."
    And the page doesn't say "that boss is evil"
    When I press "Show it"
    Then the Chat panel says "that boss is evil"
    And I can press "Hide it"

  @screen @6b/answered-on-twitch
  Scenario: Answers given on Twitch show here
    Given AutoMod held "that boss is evil" from Kettle_Kat
    And AutoMod held "the ending is sad" from Rookwood
    And I have the dashboard open
    When ModMina chooses "Allow" for Kettle_Kat on Twitch
    Then Kettle_Kat's message says "allowed by ModMina"
    When ModMina chooses "Deny" for Rookwood on Twitch
    Then the Chat panel says "ModMina denied a message from Rookwood."
    And the page has no "Allow"

  @screen @chat/held-answer-failed @chat/held-for-too-long
  Scenario: An answer that never reached Twitch can be given again, unless Twitch let the message go
    Given AutoMod held "that boss is evil" from Kettle_Kat
    And Twitch can't be reached
    And I have the dashboard open
    When I press "Allow" on Kettle_Kat's message
    Then the Chat panel says "Couldn't allow it: Twitch could not be reached. Try again."
    And I can press "Allow"
    And I can press "Deny"
    When Twitch answers again
    And Twitch lets the held message go
    And I press "Allow" on Kettle_Kat's message
    Then the Chat panel says "Twitch had already let Kettle_Kat's message go, so it couldn't be allowed."
