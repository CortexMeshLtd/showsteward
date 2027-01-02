Feature: Rules before, during and after an ad break

  Background:
    Given I have the widget "Goal bar"

  @screen @32e/ad-warning-and-hide-all
  Scenario: Make a rule that hides the overlay before an ad
    Given I have the rule "Before ads", with:
      | what         | is                            |
      | When it runs | An ad break is about to start |
    And I have the rule "Before ads" open
    When I press "Add a step"
    And I choose "Show or hide a widget"
    And I press "Test this rule"
    Then the page says "Choose what to show or hide."
    And a screen reader reads out:
      | name                 |
      | What to show or hide |
      | Do                   |
    When I choose "The whole overlay" for "What"
    And I choose "Hide it" for "Do"
    Then the page says "While it is hidden, nothing on the overlay is seen or heard"
    When I type "30" in "How many seconds before the ad"
    Then the page says "An ad break is 30 seconds away"

  @screen @overlays/ad-warning-time-limits
  Scenario: How long before an ad a rule can start
    Given I have the rule "Before ads", with:
      | what                           | is                            |
      | When it runs                   | An ad break is about to start |
      | How many seconds before the ad | 60                            |
    And I have the rule "Before ads" open
    When I type "9" in "How many seconds before the ad"
    Then the page says "Type a whole number from 10 to 600."
    And ShowSteward isn't asked to do anything
    When I type "601" in "How many seconds before the ad"
    Then the page says "Type a whole number from 10 to 600."
    And ShowSteward isn't asked to do anything
    When I type "10" in "How many seconds before the ad"
    Then the page says "An ad break is 10 seconds away"
    When I type "600" in "How many seconds before the ad"
    Then the page says "An ad break is 10 minutes away"

  @screen @32e/ad-end-runs-command @65/big-win-triggers
  Scenario: What a rule can start with and do
    Given I have the command "!back"
    And I have the rule "After ads", with:
      | what         | is               |
      | When it runs | An ad break ends |
    And I have the rule "After ads" open
    When I press "Add a trigger"
    Then "Someone hits the slots jackpot" is in the list "Viewer points"
    And "A heist crew takes home a big win" is in the list "Viewer points"
    When I press the key "Escape"
    And I press "Add a step"
    Then "Emote wall on or off" is in the list "On stream"
    When I choose "Run a command or another rule"
    Then I can choose "!back" for "Which command or rule to run"

  @core @32e/test-rule-changes-nothing
  Scenario Outline: Testing a rule says what it would do, and viewers notice nothing
    Given OBS is connected
    And my overlay is open in OBS
    And I have the widget "Emote wall"
    And I have the command "!back", with:
      | what          | is          |
      | Reply in chat | We're back! |
    And I have the rule "Try me", with:
      | what | is     |
      | Step | <step> |
    When I test the rule "Try me"
    Then the rule "Try me" says '<result>'
    And on stream, "Goal bar" is showing
    And the widget "Emote wall" is on
    And nothing changes in OBS
    And nothing is said in chat

    Examples:
      | step                      | result                                  |
      | Hide the whole overlay    | Test run: would hide the overlay        |
      | Emote wall on or off: Off | Test run: would turn the emote wall off |
      | Run "!back"               | Ran "!back".                            |

  # Twitch goes on telling ShowSteward about the ad every minute, and the rules still run once for it.
  @core @overlays/hides-before-scheduled-ad
  Scenario: The overlay is hidden for a scheduled ad I snoozed, and shown after it
    Given I am live
    And I have these rules:
      | name       | when it runs                   | step                   |
      | Ads soon   | An ad break is 60 seconds away | Say "Ads soon!"        |
      | Before ads | An ad break is 30 seconds away | Hide the whole overlay |
      | After ads  | An ad break ends               | Show the whole overlay |
    And Twitch plans an ad break of 90 seconds in 5 minutes
    When I snooze the ad for 5 minutes
    And 5 minutes pass
    Then nothing is said in chat
    And on stream, "Goal bar" is showing
    When 240 seconds pass
    Then ShowSteward says "Ads soon!" in chat
    When 30 seconds pass
    Then nothing shows on stream
    When 30 seconds pass
    And an ad break of 90 seconds starts
    And 89 seconds pass
    Then nothing shows on stream
    And nothing is said in chat
    When 1 second passes
    Then on stream, "Goal bar" is showing

  @core @overlays/ad-heard-of-late
  Scenario: Changing the time doesn't warn of an ad that is nearly here, and one heard of late is warned of at once
    Given I am live
    And I have these rules:
      | name     | when it runs                   | step            |
      | Ads soon | An ad break is 30 seconds away | Say "Ads soon!" |
    And Twitch plans an ad break of 90 seconds in 40 seconds
    When I change the rule "Ads soon" to have:
      | what         | is                             |
      | When it runs | An ad break is 60 seconds away |
    And 40 seconds pass
    Then nothing is said in chat
    When 5 minutes pass
    And Twitch plans an ad break of 90 seconds in 20 seconds
    Then ShowSteward says "Ads soon!" in chat
    When I turn off the rule "Ads soon"
    And Twitch plans an ad break of 90 seconds in 5 minutes
    And 5 minutes pass
    Then nothing is said in chat

  @core @overlays/pc-clock-is-wrong
  Scenario Outline: The warning is on time when my computer's clock is wrong
    Given my computer's clock is 4 minutes <wrong>
    And I am live
    And I have these rules:
      | name     | when it runs                   | step            |
      | Ads soon | An ad break is 30 seconds away | Say "Ads soon!" |
    And Twitch plans an ad break of 90 seconds in 300 seconds
    When 268 seconds pass
    Then nothing is said in chat
    When 2 seconds pass
    Then ShowSteward says "Ads soon!" in chat

    Examples:
      | wrong |
      | fast  |
      | slow  |

  @core @overlays/when-ad-break-ends
  Scenario: After the ads, my rule runs a command that only moderators can use
    Given I am live
    And I have the command "!back", with:
      | what           | is                                 |
      | Reply in chat  | We're back!                        |
      | Who can use it | Mods                               |
      | Cooldown       | 10 minutes, but not for moderators |
    And I have these rules:
      | name      | when it runs     | step        |
      | After ads | An ad break ends | Run "!back" |
    And ModMina said "!back" in chat
    When an ad break of 90 seconds starts
    And 88 seconds pass
    Then nothing is said in chat
    When 2 seconds pass
    Then ShowSteward says "We're back!" in chat

  @core @overlays/ads-one-after-another
  Scenario: Two ad breaks that follow each other end once, and so does one my stream ends in
    Given I am live
    And I have these rules:
      | name      | when it runs     | step        |
      | After ads | An ad break ends | Say "Back!" |
    When an ad break of 90 seconds starts
    And 60 seconds pass
    And an ad break of 90 seconds starts
    And 88 seconds pass
    Then nothing is said in chat
    When 2 seconds pass
    Then ShowSteward says "Back!" in chat
    When an ad break of 90 seconds starts
    And 60 seconds pass
    And my stream ends
    Then ShowSteward says "Back!" in chat

  @by-hand @to-build @32e/real-snooze @32e/real-ad-hides-overlay
  Scenario: Snooze a real ad, then let it hide the overlay
    Given I am live
    And my channel is an Affiliate
    And I have the command "!back", with:
      | what          | is          |
      | Reply in chat | We're back! |
    And I have these rules:
      | name       | when it runs                   | step                   |
      | Before ads | An ad break is 30 seconds away | Hide the whole overlay |
      | After ads  | An ad break ends               | Run "!back"            |
    When I snooze the ad for 5 minutes
    And the time the ad had before comes
    Then on stream, "Goal bar" is showing
    When a scheduled ad is 30 seconds away
    Then nothing shows on stream
    When the ad break ends
    Then ShowSteward says "We're back!" in chat
    When I press "Show it"
    Then on stream, "Goal bar" is showing
