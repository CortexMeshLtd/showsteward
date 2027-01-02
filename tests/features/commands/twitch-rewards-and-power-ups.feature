Feature: Twitch's own rewards and Power-ups

  @core @77/twitch-reward-power-up-alerts
  Scenario: A viewer highlights their message, and spends bits on a Power-up
    Given I have just installed ShowSteward
    And I am live
    When Kettle_Kat redeems "Highlight my message" with "hello stream"
    Then Kettle_Kat's "Twitch's own reward" alert plays, with:
      | words                |
      | Highlight my message |
      | hello stream         |
    When Kettle_Kat's "Twitch's own reward" alert finishes
    And 2 seconds pass
    And Rookwood uses the Power-up "Gigantify an emote" for 300 bits
    Then Rookwood's "Power-up" alert plays, with:
      | words              |
      | Gigantify an emote |
    And Rookwood's cheer alert doesn't play
    And 0 alerts are waiting
    And Activity says "Rookwood used Gigantify an emote · 300 bits"

  @screen @commands/reward-and-power-up-in-alerts
  Scenario: Both alerts are on to begin with
    Given I have just installed ShowSteward
    When I open the Alerts page
    Then the list "Twitch" ends with:
      | alert               | is |
      | Twitch's own reward | on |
      | Power-up            | on |

  @screen @77/reward-and-power-up-triggers
  Scenario: I choose which reward or Power-up starts a rule
    Given I have the rules "Highlights, Power-ups"
    When I open the rule "Highlights"
    And I press "Add a trigger"
    Then "Someone uses one of Twitch's own rewards" says "New"
    And "Someone uses a Power-up" says "New"
    When I press "Someone uses one of Twitch's own rewards"
    Then I can choose these for "Which":
      | choice                          |
      | Any of them                     |
      | Highlight my message            |
      | Send a message in sub-only mode |
      | Unlock a random sub emote       |
      | Choose an emote to unlock       |
      | Modify a single emote           |
    And the rule can use "{user}, {reward}, {cost}, {input}, {emote}"
    When I press "Save"
    And I open the rule "Power-ups"
    And I add the trigger "Someone uses a Power-up"
    Then I can choose these for "Which":
      | choice                |
      | Any Power-up          |
      | Message effects       |
      | On-screen celebration |
      | Gigantify an emote    |
    And the rule can use "{user}, {power_up}, {bits}, {amount}, {message}, {emote}"

  @core @commands/rule-for-one-twitch-reward
  Scenario: A rule runs only for the reward I chose, or for any
    Given I have these rules:
      | name      | trigger                                                          |
      | Highlight | Someone uses one of Twitch's own rewards: "Highlight my message" |
      | Any       | Someone uses one of Twitch's own rewards: "Any of them"          |
    When Kettle_Kat redeems "Unlock a random sub emote"
    Then the rule "Any" runs 1 time
    And the rule "Highlight" doesn't run
    When Kettle_Kat redeems "Highlight my message"
    Then the rule "Any" runs 2 times
    And the rule "Highlight" runs 1 time

  @by-hand @to-build @commands/real-reward-and-power-up
  Scenario: Twitch really sends both
    Given I am live as an Affiliate or Partner
    When a second account highlights a message and then uses a Power-up
    Then an alert plays for each of them
