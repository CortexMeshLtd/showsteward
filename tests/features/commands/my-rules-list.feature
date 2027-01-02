Feature: Making rules, and the list of them

  @screen @8a/new-rule-unsaved @8a/chat-trigger-first-save
  Scenario: I make my first rule
    Given I have no rules
    When I open the Automation page
    Then the page says "No rules yet"
    When I press "New rule" on "No rules yet"
    Then the page says "Name this rule"
    And "Triggers" says "No trigger yet"
    And the page says "Not saved yet"
    When I type "Water" in "Rule name"
    And I add the trigger "Someone chats"
    And I add the check "The message contains"
    And I type "water" in "Words to look for"
    And I add the step "Send a chat message"
    And I type "Drink some water, {user}" in "Chat message"
    Then the page says "Not saved: press Save to keep your changes"
    When I press "Save"
    Then the page says "Saved a moment ago"
    And the Studio says "Automation · Water"
    And "Send a chat message" is open

  @screen @commands/leave-a-rule-unsaved
  Scenario: I leave a new rule without saving it
    Given I am on the Automation page
    When I press "New rule" on "No rules yet"
    And I type "Water" in "Rule name"
    And I go to another page
    Then I am asked "Save your changes to Water?"
    When I answer "Don't save"
    And I open the Automation page
    Then "Water" isn't in the list

  @screen @commands/new-rule-with-a-full-disk
  Scenario: A new rule my disk had no room for is there once, however often I save it
    Given I have no rules
    And I am on the Automation page
    When I press "New rule" on "No rules yet"
    And I type "Water" in "Rule name"
    And I add the trigger "Someone chats"
    And I add the step "Send a chat message"
    And I type "Drink some water" in "Chat message"
    And my disk is full
    And I press "Save"
    Then the page says "Not saved: your disk is full"
    When my disk has room again
    And I type "Drink more water" in "Chat message"
    And I press "Save"
    Then the page says "Saved a moment ago"
    And I have only the rule "Water"

  @core @8a/chat-word-answered
  Scenario: Testing a rule reaches nobody, and then it answers a word in chat
    Given I have the rule "Water", with:
      | what    | is                                              |
      | Trigger | Someone chats                                   |
      | Check   | The message contains "water"                    |
      | Check   | At most once every 60 seconds                   |
      | Step    | Send a chat message: "Drink some water, {user}" |
    When I test the rule "Water", with:
      | what    | is           |
      | Message | I need water |
    Then nothing is sent to Twitch
    When these people chat:
      | who        | says         |
      | Kettle_Kat | hello        |
      | Rookwood   | I need WATER |
    Then ShowSteward answers only Rookwood
    And ShowSteward says "Drink some water, Rookwood" in chat

  @screen @8a/test-this-rule
  Scenario: I test a rule and see each part
    Given I have the rule "Water", with:
      | what    | is                                              |
      | Trigger | Someone chats                                   |
      | Check   | The message contains "water"                    |
      | Step    | Send a chat message: "Drink some water, {user}" |
    And I have the rule "Water" open
    When I type "I need water" in "{message}"
    And I press "Test this rule"
    Then the test says:
      | line                                 |
      | Trigger matched                      |
      | Check passed                         |
      | Test run: shown in the chat log only |
      | Ran                                  |
    When I type "hello" in "{message}"
    And I press "Test this rule"
    Then the test says:
      | line                                                 |
      | Trigger matched                                      |
      | Check failed                                         |
      | It would not run: The text does not contain "water". |

  @screen @8a/duplicate-and-delete
  Scenario: I copy the rule I have open, and delete the copy
    Given I have the rule "Water" open
    When I press "Duplicate"
    Then "Water 2" opens
    And I am told 'Copied as "Water 2"'
    When I press "Delete"
    Then I am asked "Delete Water 2?"
    When I answer "Delete"
    Then the Automation page opens
    And I am told "Deleted Water 2"
    And "Water" is in the list
    And "Water 2" isn't in the list

  @screen @8a/rule-more-menu @8a/move-to-top-and-copy
  Scenario: The menu of each rule moves, copies and deletes it
    Given I have the rules "Raid lights, Hello, Bye, Thanks, Water"
    And I am on the Automation page
    When I open the menu of "Hello"
    Then I can press:
      | button             |
      | Move to the top    |
      | Move up            |
      | Move down          |
      | Move to the bottom |
      | Duplicate          |
      | Delete             |
    When I choose "Move to the top" in the menu of "Water"
    Then my rules are in the order "Water, Raid lights, Hello, Bye, Thanks"
    And "Water" says "1"
    And I am told "Moved Water to the top"
    When I choose "Duplicate" in the menu of "Water"
    Then my rules are in the order "Water, Water 2, Raid lights, Hello, Bye, Thanks"
    And I am told 'Copied as "Water 2"'
    When I choose "Delete" in the menu of "Water"
    And I answer "Keep it"
    Then "Water" is in the list
    When I choose "Delete" in the menu of "Water"
    And I answer "Delete"
    Then my rules are in the order "Water 2, Raid lights, Hello, Bye, Thanks"

  @screen @commands/search-my-rules
  Scenario: I search my rules, and look at only those that need it
    Given I have the rules "Raid lights, Water"
    And a step of the rule "Raid lights" can't work any more
    And I am on the Automation page
    When I type "wat" in "Search rules"
    Then my rules are in the order "Water"
    When I type "zebra" in "Search rules"
    Then the page says "No rules match"
    When I press "Show all"
    Then "Search rules" is empty
    And my rules are in the order "Raid lights, Water"
    When I choose "Needs a look"
    Then my rules are in the order "Raid lights"
    And "Raid lights" says which step needs a look

  @core @commands/rules-kept-over-a-restart
  Scenario: My rules stay as I left them
    Given I have the rules "Raid lights, Water"
    When I move "Water" above "Raid lights"
    And I turn off the rule "Raid lights"
    And ShowSteward restarts
    Then my rules are in the order "Water, Raid lights"
    And the rule "Raid lights" is off

  @screen @8/seven-templates
  Scenario: I start a rule from a template
    Given I am on the Automation page
    When I press "Start from a template"
    Then I can press:
      | button                        |
      | Shout out whoever raids me    |
      | Welcome a first-time chatter  |
      | Post a message when I go live |
      | Celebrate a big donation      |
      | Change OBS scene on a reward  |
      | Warn that an ad is starting   |
      | Count down while an ad plays  |
    When I press "Welcome a first-time chatter"
    Then the page says "Not saved yet"
    When I press "Save"
    Then the rule "Welcome a first-time chatter" has:
      | what    | is                      |
      | Trigger | Someone chats           |
      | Check   | First time in your chat |
      | Check   | The stream is live      |
      | Step    | Send a chat message     |
    When I press "Back"
    Then "Welcome a first-time chatter" is in the list
