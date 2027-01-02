Feature: Goal bars, for a target of my own or a charity campaign

  @screen @75/own-target-page
  Scenario: The settings of a new goal bar, and what it can count
    Given "Your currency" is set to "Pounds (£)"
    And I have the counter "Creepers", with:
      | what | is |
      | Now  | 8  |
    When I make a new goal bar in the layout "Main"
    Then these say:
      | what              | says                                 |
      | Counts            | Donations                            |
      | Target            | 100                                  |
      | Money             | GBP                                  |
      | So far            | Change it if some came in another way |
      | When it's reached | Stay full                            |
    And I can choose these for "Counts":
      | choice        |
      | Donations     |
      | Bits          |
      | New subs      |
      | Gift subs     |
      | New followers |
      | A counter     |
    When I choose "New followers" for "Counts"
    Then the page has no "Money"
    When I choose "A counter" for "Counts"
    And I choose "Creepers" for "Which counter"
    Then "So far" says "8"
    And I can't type in "So far"

  @core @donations/goal-bar-seen-in-obs
  Scenario Outline: What viewers see on a goal bar
    Given I have the goal "Goal bar", with:
      | what   | is       |
      | Counts | <counts> |
      | So far | <now>    |
      | Target | <target> |
    When my overlay opens in OBS
    Then on stream, "Goal bar" says "<words>"

    Examples:
      | counts        | now     | target | words           |
      | Donations     | £0      | £100   | £0 of £100      |
      | Donations     | £352.50 | £500   | £352.50 of £500 |
      | New followers | 0       | 2      | 0 of 2          |
      | Bits          | 110     | 100    | 110 of 100      |

  @core @donations/goal-bar-counts-each
  Scenario Outline: Each kind of support moves its own bar
    Given Ko-fi is connected
    And I have the goal "Goal bar", with:
      | what   | is       |
      | Counts | <counts> |
      | So far | 0        |
    When <what happens>
    Then the goal "Goal bar" is at <now>

    Examples:
      | counts        | what happens                        | now |
      | Donations     | Kettle_Kat donates £5.00 on Ko-fi   | 5   |
      | Donations     | Kettle_Kat donates US$5.00 on Ko-fi | 0   |
      | Bits          | Kettle_Kat cheers 100 bits          | 100 |
      | New subs      | SubSam subscribes at tier 1         | 1   |
      | New subs      | Kettle_Kat gifts 1 sub              | 0   |
      | Gift subs     | Kettle_Kat gifts 1 sub              | 1   |
      | Gift subs     | Kettle_Kat gifts 5 subs             | 5   |
      | New followers | Kettle_Kat follows me               | 1   |

  @core @donations/goal-bar-reached
  Scenario Outline: What the bar does when it is reached
    Given I have the goal "Goal bar", with:
      | what              | is       |
      | Counts            | Bits     |
      | So far            | 90       |
      | Target            | 100      |
      | When it's reached | <choice> |
    When Kettle_Kat cheers 20 bits
    Then the goal "Goal bar" is at <now>
    And on stream, "Goal bar" <is> showing

    Examples:
      | choice      | now | is    |
      | Stay full   | 110 | is    |
      | Start again | 10  | is    |
      | Hide        | 110 | isn't |

  @core @75/counter-hide-and-rule
  Scenario: A bar that follows a counter, past its target and back
    Given I have the counter "Creepers", with:
      | what | is |
      | Now  | 8  |
    And I have the goal "Goal bar", with:
      | what              | is       |
      | Counts            | Creepers |
      | Target            | 10       |
      | When it's reached | Hide     |
    And I have the rule "Party", with:
      | what        | is                           |
      | Starts from | A goal bar reaches its target |
    When I add 2 to the counter "Creepers"
    Then the rule "Party" runs 1 time
    And on stream, "Goal bar" isn't showing
    When I add 1 to the counter "Creepers"
    Then the counter "Creepers" is at 11
    And the rule "Party" doesn't run
    When I set the counter "Creepers" to 3
    Then on stream, "Goal bar" is showing
    And the goal "Goal bar" is at 3
    When I delete the counter "Creepers"
    Then on stream, "Goal bar" isn't showing

  @screen @donations/goal-rule-in-its-own-words
  Scenario: The rule editor says when a goal starts a rule, and what the rule can say about it
    Given I have the rule "Party", with:
      | what        | is                            |
      | Starts from | A goal bar reaches its target |
    When I open the rule "Party"
    And I press "A goal bar reaches its target"
    Then "A goal bar reaches its target" says "Any goal bar with a target of its own, once each time it fills. Gives {goal}, {current} and {target}."

  @core @75/rehearsal-followers
  Scenario: Tests and pretend followers leave my goal as it was
    Given I have the goal "Goal bar", with:
      | what              | is            |
      | Counts            | New followers |
      | So far            | 0             |
      | Target            | 2             |
      | When it's reached | Start again   |
    And I have the rule "Party", with:
      | what        | is                           |
      | Starts from | A goal bar reaches its target |
    When I send a test follow
    Then somebody's follow alert plays
    And on stream, "Goal bar" says "0 of 2"
    When I start a rehearsal
    And 2 pretend viewers follow me
    Then on stream, "Goal bar" says "0 of 2"
    And the rule "Party" runs 1 time
    When 1 pretend viewer follows me
    Then on stream, "Goal bar" says "1 of 2"
    And the goal "Goal bar" is at 0
    When I end the rehearsal
    Then on stream, "Goal bar" says "0 of 2"
    And the rule "Party" doesn't run

  @screen @44/add-goal-bar
  Scenario: Adding a goal bar from my campaign, and choosing another service
    Given I follow "Build for SpecialEffect" on Tiltify
    And "Build for SpecialEffect" is at "£352.50 with no goal"
    And Twitch charity isn't connected
    And I am on the Tiltify page
    When I press "Add a goal bar"
    Then I am told "Goal bar added"
    And "Which campaign" says "Tiltify"
    And the page says "£352.50 raised · no goal set on Tiltify"
    And "A charity campaign" is chosen
    When I choose "Twitch charity" for "Which campaign"
    Then the page says "Twitch charity isn't connected"
    And the page says "Until then the bar is hidden."
    When I disconnect Tiltify
    Then the page says "No charity service is connected"

  @core @42/goal-taken-off
  Scenario: The goal is taken off the campaign
    Given I follow "Build for SpecialEffect" on Tiltify
    And "Build for SpecialEffect" is at "£412.50 of £1,000"
    And I have the goal "Goal bar", with:
      | what           | is      |
      | Which campaign | Tiltify |
    When "Build for SpecialEffect" is at "£412.50 with no goal"
    Then on stream, "Goal bar" says "£412.50 raised"
    And on stream, "Goal bar" has no bar to fill

  @core @donations/goal-bar-which-campaign
  Scenario: Which campaign the bar follows, and a name of my own
    Given I follow "Build for SpecialEffect" on Tiltify
    And "Build for SpecialEffect" is at "£352.50 of £500"
    And I follow "Comedy for kids" on DonorDrive
    And Twitch charity isn't connected
    When I make the goal "Goal bar", with:
      | what           | is      |
      | Which campaign | Tiltify |
    Then on stream, "Goal bar" says "Build for SpecialEffect"
    And on stream, "Goal bar" says "£352.50 of £500"
    When I change the goal "Goal bar" to have:
      | what           | is         |
      | Which campaign | DonorDrive |
    Then on stream, "Goal bar" says "Comedy for kids"
    When I change the goal "Goal bar" to have:
      | what           | is             |
      | Which campaign | Twitch charity |
    Then on stream, "Goal bar" isn't showing
    When I change the goal "Goal bar" to have:
      | what           | is                     |
      | Which campaign | Whichever is connected |
    Then on stream, "Goal bar" says "Build for SpecialEffect"
    When I change the goal "Goal bar" to have:
      | what | is           |
      | Name | For the kids |
    Then on stream, "Goal bar" says "For the kids"
    And on stream, "Goal bar" says "£352.50 of £500"

  @core @donations/goal-bar-when-campaign-ends
  Scenario Outline: What the bar does when the campaign on Twitch ends
    Given I follow "Cats in hats" on Twitch charity
    And "Cats in hats" is at "£80 of £200"
    And I have the goal "Goal bar", with:
      | what                | is             |
      | Which campaign      | Twitch charity |
      | No campaign running | <choice>       |
    When "Cats in hats" ends on Twitch charity
    Then on stream, "Goal bar" <is> showing
    And viewers <see> "£80 of £200"

    Examples:
      | choice            | is    | see       |
      | Hide the bar      | isn't | don't see |
      | Keep the last one | is    | see       |
