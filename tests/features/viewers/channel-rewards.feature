Feature: My channel rewards in one list

  Background:
    Given I am signed in to Twitch

  @screen @9b/rewards-made-here-and-elsewhere
  Scenario: Rewards made here, and rewards made on Twitch
    Given I have these channel rewards:
      | name        | made on     | cost | cooldown  | at most in a stream | animation    |
      | Hydrate!    | ShowSteward | 500  | 5 minutes | 10                  | Water splash |
      | Pick a song | Twitch      | 300  |           |                     |              |
    And 10 more channel rewards were made on Twitch
    When I open the Channel rewards page
    Then the page says:
      | words                                   |
      | 12 of 50 used                           |
      | These can be seen here, but not changed |
    And the list "Made in ShowSteward" has:
      | Reward   | Cost | Limits              | What plays   | Done |
      | Hydrate! | 500  | 5 min · 10 a stream | Water splash | Auto |
    And 3 rewards show under "Made elsewhere"
    And I can press:
      | button           |
      | Edit             |
      | Manage on Twitch |
    When I press "Show all"
    Then 11 rewards show under "Made elsewhere"
    And I can press "Show fewer"
    When I press "Test" on "Hydrate!"
    Then I am told "Test redemption played"
    And I am told "No points were spent. Nothing was sent to Twitch."
    When I open the channel reward "Pick a song"
    Then the page says "This reward can be seen here, but not changed"

  @screen @viewers/reward-row-words
  Scenario: Each row says how a reward is set
    Given I have these channel rewards:
      | name           | cooldown  | at most in a stream | when redeemed              | chat message | own rule | viewers                        |
      | Hydrate!       | 5 minutes | 10                  | Mark as done automatically |              |          | can redeem it                  |
      | Stretch!       |           |                     | Mark as done automatically | Up we get!   |          | can't see it                   |
      | Name a chicken |           |                     | I'll approve each one      |              |          | can see it, and it is paused   |
      | Dance          |           |                     | Mark as done automatically |              |          | can't see it, and it is paused |
      | Sing           |           | 1                   | Mark as done automatically |              |          | have redeemed it 1 time        |
    When I open the Channel rewards page
    Then the list "Made in ShowSteward" has:
      | Reward         | Mark    | Limits              | What plays                                   | Done        |
      | Hydrate!       |         | 5 min · 10 a stream | The Channel reward alert                     | Auto        |
      | Stretch!       | Hidden  | None                | The Channel reward alert, and a chat message | Auto        |
      | Name a chicken | Paused  | None                | Nothing on screen                            | You approve |
      | Dance          | Hidden  | None                | The Channel reward alert                     | Auto        |
      | Sing           | Used up | 1 a stream          | The Channel reward alert                     | Auto        |

  @screen @viewers/reward-changed-as-a-rule
  Scenario: A reward whose rule I changed in the rule editor
    Given I have these channel rewards:
      | name  | own rule |
      | Dance | Dance    |
    When I change the rule "Dance" to have:
      | what   | is             |
      | Step 1 | Wait 2 seconds |
    And I open the Channel rewards page
    Then the page says 'Your rule "Dance"'
    When I open the channel reward "Dance"
    Then the page says "Changed in the rule editor"
    And I can press "Open as a rule"

  @core @viewers/reward-with-my-own-rule
  Scenario: The list says when a reward plays my own rule
    Given I have these channel rewards:
      | name     | own rule |
      | Hydrate! | Hydrate! |
      | Stretch! | Stretch! |
    When I turn off the rule "Stretch!"
    Then the channel reward "Stretch!" has:
      | what       | is                          |
      | What plays | Your rule "Stretch!" is off |
    When I change the rule "Hydrate!" to have:
      | what   | is             |
      | Step 1 | Wait 2 seconds |
    Then the channel reward "Hydrate!" has:
      | what       | is                   |
      | What plays | Your rule "Hydrate!" |
    When I turn off the rule "Hydrate!"
    Then the channel reward "Hydrate!" has:
      | what       | is                          |
      | What plays | Your rule "Hydrate!" is off |

  @screen @viewers/find-a-reward
  Scenario: Find a reward among more than 12
    Given I have the channel reward "Hydrate!"
    And I have 12 more channel rewards
    When I open the Channel rewards page
    Then "Find a reward" is empty
    And "Sort by" is set to "Your order"
    When I type "hydrate" in "Find a reward"
    Then the list "Made in ShowSteward" has:
      | Reward   |
      | Hydrate! |
    When I type "zebra" in "Find a reward"
    Then the page says "No reward matches"
    When I press "Show them all"
    Then the list "Made in ShowSteward" has 13 rows

  @screen @viewers/sort-rewards
  Scenario Outline: Put my rewards in another order
    Given I have these channel rewards:
      | name     | cost |
      | Hydrate! | 500  |
      | Airhorn  | 900  |
      | Zoom     | 100  |
      | Confetti | 700  |
    And I have 9 more channel rewards
    And I am on the Channel rewards page
    When I set "Sort by" to "<order>"
    Then the list "Made in ShowSteward" goes from "<first>" to "<last>"

    Examples:
      | order | first   | last    |
      | Cost  | Zoom    | Airhorn |
      | Name  | Airhorn | Zoom    |

  @screen @viewers/rewards-in-your-order
  Scenario: I put my rewards in my own order
    Given I have the channel rewards "Hydrate!, Airhorn, Stretch!"
    When I open the Channel rewards page
    Then the page says "Twitch has its own order for viewers, which no app can change."
    When I move "Stretch!" above "Airhorn"
    Then the list "Made in ShowSteward" has:
      | Reward   |
      | Hydrate! |
      | Stretch! |
      | Airhorn  |
    When I go to "Move Stretch!" with the keyboard
    And I press the key "Down"
    And I press the key "Up"
    And I press the key "Up"
    Then the list "Made in ShowSteward" has:
      | Reward   |
      | Stretch! |
      | Hydrate! |
      | Airhorn  |

  @screen @viewers/your-order-among-many
  Scenario: My order goes on when I have looked for one, or sorted them otherwise
    Given I have the channel reward "Hydrate!"
    And I have 12 more channel rewards
    When I open the Channel rewards page
    Then "Sort by" is set to "Your order"
    And the list "Made in ShowSteward" goes from "Hydrate!" to "Reward 12"
    When I move "Reward 12" above "Hydrate!"
    And I set "Sort by" to "Name"
    Then no reward can be moved
    When I set "Sort by" to "Your order"
    Then the list "Made in ShowSteward" goes from "Reward 12" to "Reward 11"
    When I type "hydrate" in "Find a reward"
    Then no reward can be moved

  @screen @viewers/order-of-rewards-made-elsewhere
  Scenario: Rewards made elsewhere have a place in my order too
    Given these channel rewards were made on Twitch:
      | name        | cost |
      | Pick a song | 300  |
      | First       | 1    |
      | Posture     | 200  |
    When I open the Channel rewards page
    Then the rewards under "Made elsewhere" are "First, Posture, Pick a song"
    When I move "Pick a song" above "First"
    Then the rewards under "Made elsewhere" are "Pick a song, First, Posture"
    When Twitch can't be reached
    And I move "Posture" above "Pick a song"
    And 5 seconds pass
    Then the rewards under "Made elsewhere" are "Posture, Pick a song, First"

  @core @viewers/reward-order-kept
  Scenario: My order is kept, a new reward goes last, and a deleted one leaves no hole
    Given I have the channel rewards "Hydrate!, Airhorn, Stretch!"
    When I move "Stretch!" above "Hydrate!"
    And ShowSteward restarts
    And I make the channel reward "Dance"
    Then my channel rewards are in the order "Stretch!, Hydrate!, Airhorn, Dance"
    When I delete the channel reward "Hydrate!"
    And "Airhorn" is deleted on Twitch
    Then my channel rewards are in the order "Stretch!, Dance"
    When I move "Dance" above "Stretch!"
    Then my channel rewards are in the order "Dance, Stretch!"

  @core @viewers/reward-order-everywhere
  Scenario: Every list of my rewards has my order, on another computer too
    Given I have the channel rewards "Hydrate!, Airhorn, Stretch!"
    When I move "Stretch!" above "Hydrate!"
    Then the rewards a rule can wait for are in the order "Stretch!, Hydrate!, Airhorn"
    When I bring in a set-up file of only "Alerts, commands, rewards and rules" on another computer
    Then my channel rewards are in the order "Stretch!, Hydrate!, Airhorn"

  @core @viewers/reward-made-again-beside-the-old-one
  Scenario: A reward I recreate goes where the old one was
    Given I have the channel rewards "Hydrate!, Airhorn"
    And these channel rewards were made on Twitch:
      | name        | cost |
      | Pick a song | 300  |
    When I move "Pick a song" above "Airhorn"
    And I recreate the channel reward "Pick a song" as "Song please"
    Then my channel rewards are in the order "Hydrate!, Song please, Airhorn, Pick a song"

  @screen @viewers/fifty-rewards
  Scenario: Twitch has room for no more, and none was made here
    Given 50 channel rewards were made on Twitch
    When I open the Channel rewards page
    Then the page says:
      | words                    |
      | 50 of 50 used            |
      | No rewards made here yet |
    And I can't press "New reward"

  @screen @viewers/rewards-stay-when-offline
  Scenario: Twitch stops answering while my rewards are open
    Given I have the channel reward "Hydrate!", with:
      | what      | is           |
      | Animation | Water splash |
    And I have 11 more channel rewards
    And Twitch can't be reached
    When I open the Channel rewards page
    Then the page says "Twitch did not answer"
    When Twitch answers again
    Then "Hydrate!" is in the list
    And the page doesn't say "Twitch did not answer"
    And the page has no "Find a reward"
    And the page has no "Sort by"
    When Twitch can't be reached
    And I turn off "Hydrate!"
    Then I am told 'Could not hide "Hydrate!"'
    And "Hydrate!" is on
    When 1 minute passes
    And the rule "Hydrate!" is changed in another window
    Then the page says "Twitch did not answer"
    And "Hydrate!" is in the list
