Feature: Make a channel reward

  Background:
    Given I am signed in to Twitch
    And my channel is an Affiliate

  @core @9b/new-reward-saved-to-twitch @9b/redemption-plays-own-animation
  Scenario: A new reward, from making it to somebody redeeming it
    Given the reward alert is on
    When I make the channel reward "Hydrate!", with:
      | what                             | is                 |
      | Cost                             | 750                |
      | Description                      | Have a sip with me |
      | Ask the viewer to type something | on                 |
      | Colour                           | #1E90FF            |
      | Cooldown                         | 5 minutes          |
      | At most in a stream              | 10                 |
      | At most for each viewer          | 2                  |
      | Animation                        | Water splash       |
      | Chat message                     | Drink up, {user}!  |
    Then on Twitch, "Hydrate!" has:
      | what                             | is                 |
      | Cost                             | 750                |
      | Description                      | Have a sip with me |
      | Ask the viewer to type something | on                 |
      | Colour                           | #1E90FF            |
      | Cooldown                         | 5 minutes          |
      | At most in a stream              | 10                 |
      | At most for each viewer          | 2                  |
    When Kettle_Kat redeems "Hydrate!" with "Tea"
    Then the animation "Water splash" plays
    And Kettle_Kat's reward alert doesn't play
    And ShowSteward says "Drink up, Kettle_Kat!" in chat

  @core @viewers/reward-name-just-taken
  Scenario: Twitch doesn't take my new reward, until it does
    Given I have the channel reward "Hydrate!"
    When I make the channel reward "hydrate!"
    Then I am told 'You already have a reward called "Hydrate!". Twitch needs each reward to have its own name.'
    When Twitch refuses, as "AutoMod turned down the title"
    And I make the channel reward "Stretch!"
    Then I am told "Twitch's AutoMod turned down the name or description. Try other words."
    And on Twitch, my channel rewards are:
      | name     |
      | Hydrate! |
    When Twitch can't be reached
    And I make the channel reward "Stretch!"
    Then I am told "Twitch could not be reached just now, so nothing changed. Try again in a moment."
    When Twitch answers again
    And I make the channel reward "Stretch!", with:
      | what   | is |
      | Paused | on |
    Then on Twitch, "Stretch!" has:
      | what                  | is  |
      | Viewers can see it    | yes |
      | Viewers can redeem it | no  |

  @screen @viewers/new-reward-made
  Scenario: Fill in a new reward, with a message for chat
    Given I have the channel reward "Hydrate!"
    And I am on the Channel rewards page
    When I press "New reward"
    Then the page has these settings:
      | setting                              | is        |
      | Cost                                 | 500       |
      | Cooldown                             | 5 minutes |
      | Most times a stream                  | off       |
      | Most times a stream, for each viewer | off       |
    And "Mark as done automatically" is chosen
    And I can't press "Test", as "Save the reward first."
    When I type "hydrate!" in "Name"
    Then I can't press "Save to Twitch", as "You already have a reward with this name."
    When I type "Stretch!" in "Name"
    And I turn on "Also send a chat message"
    And I press "Save to Twitch"
    Then "Chat message" says "Enter the chat message, or untick it."
    And ShowSteward isn't asked to do anything
    When I type "Up we get!" in "Chat message"
    And I press "Save to Twitch"
    Then I am told 'Made "Stretch!" on Twitch'
    And I can press "Test"

  @screen @viewers/reward-wrong-box
  Scenario Outline: A box that can't be right says so
    Given I am making the channel reward "Hydrate!"
    When I set "<box>" to "<typed>"
    And I press "Save to Twitch"
    Then "<box>" says "<words>"
    And ShowSteward isn't asked to do anything

    Examples:
      | box      | typed         | words                                            |
      | Name     |               | The name must not be empty.                      |
      | Cost     | lots          | Enter the cost as a whole number of points.      |
      | Cost     | 0             | The cost must be at least 1 point.               |
      | Cost     | 1,000,000,001 | The cost must be at most 1,000,000,000 points.   |
      | Cooldown | a while       | Enter the cooldown as a whole number of minutes. |
      | Cooldown | 0             | The cooldown must be at least 1 minute.          |
      | Cooldown | 10081         | The cooldown must be at most 7 days.             |

  @screen @viewers/leave-unsaved-reward
  Scenario: What I typed stays until Twitch has it
    Given I am making the channel reward "Hydrate!"
    When I press "Back"
    Then I am asked 'Save your changes to "Hydrate!"?'
    And I can press:
      | button       |
      | Don't save   |
      | Keep editing |
      | Save         |
    And ShowSteward isn't asked to do anything
    When I answer "Keep editing"
    And Twitch refuses, as "AutoMod turned down the title"
    And I press "Save to Twitch"
    Then "Name" has the words "Hydrate!"
    And the page says "Not saved to Twitch: see the note in red above"
    When Twitch doesn't answer
    And I press "Save to Twitch"
    Then "Name" has the words "Hydrate!"
    And the page says "Not saved to Twitch: see the note in red above"

  @by-hand @viewers/reward-on-real-twitch @to-build
  Scenario: The reward looks right on Twitch itself
    Given I am making the channel reward "Hydrate!"
    When I fill in every box
    And I press "Save to Twitch"
    Then Twitch's own rewards page shows the same name, cost, description, colour, cooldown and limits
