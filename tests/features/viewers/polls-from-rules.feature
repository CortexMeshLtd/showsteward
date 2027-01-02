Feature: Polls and predictions run by a rule

  Background:
    Given I am signed in to Twitch
    And my channel is an Affiliate

  @screen @9j/rule-steps
  Scenario: The steps for polls and predictions
    Given I have a new rule open
    When I press "Add a step"
    Then the list "Polls and predictions" has:
      | step                                                               |
      | Start a poll                                                       |
      | End the poll                                                       |
      | Start a prediction                                                 |
      | Lock the prediction                                                |
      | Pay out or cancel the prediction Pays out points; can't be undone. |
    When I add the step "Start a poll"
    And I fill in:
      | box           | words                   |
      | Poll question | Where do we build next? |
      | Choice 1      | Castle                  |
      | Choice 2      | Dome                    |
    Then the page says 'Start a poll "Where do we build next?"'

  @core @viewers/test-poll-rule
  Scenario: Testing the rule starts nothing
    Given I have the rule "Build poll", with:
      | what        | is                                                   |
      | Starts when | I say "!build"                                       |
      | Step 1      | Start a poll: Where do we build next?, for 2 minutes |
    When I test the rule "Build poll"
    Then I am told 'Test run: would start the poll "Where do we build next?" for 2 minutes'
    And nothing is sent to Twitch

  @core @viewers/rule-runs-each-step
  Scenario: Run a poll and a prediction from chat
    Given I have these rules:
      | name       | starts when       | step 1                                               |
      | Build poll | I say "!build"    | Start a poll: Where do we build next?, for 2 minutes |
      | Poll over  | I say "!pollover" | End the poll                                         |
      | Boss bet   | I say "!bet"      | Start a prediction: Do we beat the boss?             |
      | No more    | I say "!lock"     | Lock the prediction                                  |
      | Call off   | I say "!calloff"  | Pay out or cancel the prediction: cancel it          |
    When I say "!build" in chat
    Then on Twitch, "Where do we build next?" is "running"
    When I say "!pollover" in chat
    Then on Twitch, "Where do we build next?" is "ended"
    When I say "!bet" in chat
    Then on Twitch, "Do we beat the boss?" is "running"
    When I say "!lock" in chat
    Then on Twitch, "Do we beat the boss?" is "locked"
    When I say "!calloff" in chat
    Then on Twitch, "Do we beat the boss?" is "cancelled, and the points given back"

  @core @9j/winner-from-chat
  Scenario Outline: Name the winner in chat
    Given I have the rule "Winner", with:
      | what        | is                                                                         |
      | Starts when | I say "!winner"                                                            |
      | Step 1      | Pay out or cancel the prediction: pay out the outcome named in the command |
    And the prediction "Do we beat the wither first try?" is locked, with:
      | outcome        |
      | Yes, first try |
      | No chance      |
    When I say "<typed>" in chat
    Then on Twitch, "Do we beat the wither first try?" is "paid out to <winner>"
    When I say "<typed>" in chat
    Then Activity says "There is no prediction waiting for its winner"

    Examples:
      | typed             | winner         |
      | !winner 2         | No chance      |
      | !winner no chance | No chance      |
      | !winner yes       | Yes, first try |

  @core @viewers/no-such-winner
  Scenario Outline: A winner that doesn't fit pays out nothing
    Given I have the rule "Winner", with:
      | what        | is                                                                         |
      | Starts when | I say "!winner"                                                            |
      | Step 1      | Pay out or cancel the prediction: pay out the outcome named in the command |
    And the prediction "Do we beat the wither first try?" is locked, with:
      | outcome   |
      | No chance |
      | No idea   |
    When I say "<typed>" in chat
    Then Activity says 'No outcome matches "<named>", so nothing was paid'
    And on Twitch, "Do we beat the wither first try?" is "locked"

    Examples:
      | typed          | named  |
      | !winner nobody | nobody |
      | !winner no     | no     |
      | !winner 3      | 3      |
      | !winner        |        |
