Feature: Change, copy or delete a channel reward

  Background:
    Given I am signed in to Twitch

  @core @9b/change-pause-switch-off
  Scenario: Change what a reward costs, pause it and hide it
    Given I have the channel reward "Hydrate!", with:
      | what | is  |
      | Cost | 500 |
    When I change the channel reward "Hydrate!" to have:
      | what | is  |
      | Cost | 750 |
    Then on Twitch, "Hydrate!" has:
      | what | is  |
      | Cost | 750 |
    When I change the channel reward "Hydrate!" to have:
      | what   | is |
      | Paused | on |
    Then on Twitch, "Hydrate!" has:
      | what                  | is  |
      | Viewers can see it    | yes |
      | Viewers can redeem it | no  |
    When I turn off the channel reward "Hydrate!"
    Then on Twitch, "Hydrate!" has:
      | what               | is |
      | Viewers can see it | no |
    When Twitch can't be reached
    And I change the channel reward "Hydrate!" to have:
      | what | is  |
      | Cost | 900 |
    Then I am told "Twitch could not be reached just now, so nothing changed. Try again in a moment."
    And on Twitch, "Hydrate!" has:
      | what | is  |
      | Cost | 750 |

  @screen @viewers/reward-saves-by-itself
  Scenario: A changed cost is saved by itself
    Given I have the channel reward "Hydrate!" open
    And it is "20:31"
    When I type "7" in "Cost"
    And 2 seconds pass
    Then the page says "Saves to Twitch when you leave the box"
    And ShowSteward isn't asked to do anything
    When I type "750" in "Cost"
    And I press the key "Tab"
    Then ShowSteward is asked to "Save the reward", with:
      | what | is  |
      | Cost | 750 |
    And the page says "Saved to Twitch at 20:31"
    And the page has no "Save to Twitch"
    When Twitch can't be reached
    And I type "800" in "Cost"
    And I press the key "Tab"
    Then I can press "Try again"
    When Twitch answers again
    And I press "Try again"
    Then ShowSteward is asked to "Save the reward", with:
      | what | is  |
      | Cost | 800 |

  @screen @viewers/delete-reward-question
  Scenario: Leave a reward, come back and delete it
    Given I have the channel reward "Hydrate!" open
    When I type "600" in "Cost"
    And I press "Back"
    Then ShowSteward is asked to "Save the reward", with:
      | what | is  |
      | Cost | 600 |
    And I am not asked anything
    When I open the channel reward "Hydrate!"
    And I press "Delete"
    Then I am asked 'Delete "Hydrate!"?'
    And the page says "Twitch marks any redemptions still waiting as done, so those points are not returned. To give them back, press Refund on each one on the dashboard first."
    When I answer "Keep it"
    Then "Name" has the words "Hydrate!"
    And ShowSteward isn't asked to do anything
    When I press "Delete"
    And I answer "Delete"
    Then I am told "Deleted Hydrate! from Twitch"
    And the Channel rewards page opens

  @core @9b/delete-reward
  Scenario: Deleting one reward leaves the other one working
    Given I have these channel rewards:
      | name     | animation    | own rule |
      | Hydrate! | Water splash | Splash   |
      | Stretch! | Water splash | Splash   |
    When I delete the channel reward "Hydrate!"
    Then there is no channel reward "Hydrate!"
    And on Twitch, my channel rewards are:
      | name     |
      | Stretch! |
    When Kettle_Kat redeems "Stretch!"
    Then the animation "Water splash" plays

  @core @9b/recreate-in-showsteward
  Scenario: Make my own copy of a reward made on Twitch
    Given I have the channel reward "Pick a song", with:
      | what                | is           |
      | Made on             | Twitch       |
      | Cost                | 300          |
      | Description         | I'll play it |
      | Colour              | #1E90FF      |
      | At most in a stream | 10           |
      | Animation           | Disco        |
    When Kettle_Kat redeems "Pick a song"
    Then the animation "Disco" plays
    When I recreate the channel reward "Pick a song" as "Pick a song (new)"
    Then the channel reward "Pick a song (new)" has:
      | what                | is           |
      | Made on             | ShowSteward  |
      | Cost                | 300          |
      | Description         | I'll play it |
      | Colour              | #1E90FF      |
      | At most in a stream | 10           |
      | Animation           | Disco        |

  @screen @viewers/recreate-question
  Scenario Outline: The copy gets a name that isn't taken, and Twitch opens to delete the old one
    Given I have these channel rewards:
      | name        | made on     |
      | Pick a song | Twitch      |
      | <other>     | ShowSteward |
    And I am on the Channel rewards page
    When I press "Recreate in ShowSteward" on "Pick a song"
    Then I am asked 'Recreate "Pick a song" in ShowSteward?'
    And "Name of the new reward" has the words "<name>"
    When I answer "Recreate"
    Then "dashboard.twitch.tv" opens in my browser
    And I am told "Delete the old one on Twitch to finish. Twitch's rewards page is open in your browser."

    Examples:
      | other             | name                |
      | Hydrate!          | Pick a song (new)   |
      | Pick a song (new) | Pick a song (new 2) |
