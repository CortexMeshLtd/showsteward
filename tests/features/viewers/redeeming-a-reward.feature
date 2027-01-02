Feature: A viewer redeems a channel reward

  Background:
    Given I am signed in to Twitch
    And the reward alert is on

  @core @viewers/test-a-reward
  Scenario: Test a reward, then somebody redeems it
    Given I have the channel reward "Hydrate!", with:
      | what          | is                         |
      | When redeemed | Mark as done automatically |
      | Animation     | Water splash               |
    When I test the channel reward "Hydrate!"
    Then the animation "Water splash" plays
    And nothing is sent to Twitch
    When I change the channel reward "Hydrate!" to have:
      | what      | is   |
      | Animation | none |
    And Kettle_Kat redeems "Hydrate!"
    Then Kettle_Kat's reward alert plays
    And nobody is waiting in Reward requests

  @core @9b/approve-each-redemption
  Scenario: Nothing plays until I approve, and a refund plays nothing
    Given I have the channel reward "Hydrate!", with:
      | what          | is                    |
      | When redeemed | I'll approve each one |
      | Animation     | Water splash          |
    When Kettle_Kat redeems "Hydrate!"
    And Rookwood redeems "Hydrate!"
    Then these are waiting in Reward requests:
      | who        | reward   |
      | Kettle_Kat | Hydrate! |
      | Rookwood   | Hydrate! |
    And nothing shows on stream
    When I refund Kettle_Kat's "Hydrate!"
    Then on Twitch, Kettle_Kat's "Hydrate!" is "refunded"
    And nothing shows on stream
    When I accept Rookwood's "Hydrate!"
    Then on Twitch, Rookwood's "Hydrate!" is "done"
    And the animation "Water splash" plays 1 time
    And nobody is waiting in Reward requests

  @core @viewers/accepted-on-twitch
  Scenario: Requests answered on Twitch, missed ones, and another channel's
    Given I have the channel reward "Hydrate!", with:
      | what          | is                    |
      | When redeemed | I'll approve each one |
      | Animation     | Water splash          |
    When Kettle_Kat redeems "Hydrate!"
    And Kettle_Kat's "Hydrate!" is marked "done" on Twitch's own page
    Then the animation "Water splash" plays
    And nobody is waiting in Reward requests
    When Twitch can't be reached
    And Rookwood redeems "Hydrate!"
    And Twitch answers again
    Then these are waiting in Reward requests:
      | who      | reward   |
      | Rookwood | Hydrate! |
    When I sign in to Twitch as "OtherStreamer"
    Then nobody is waiting in Reward requests

  @core @viewers/redemption-already-dealt-with
  Scenario: A redemption that was refunded without ShowSteward hearing plays nothing
    Given I have the channel reward "Hydrate!", with:
      | what          | is                    |
      | When redeemed | I'll approve each one |
      | Animation     | Water splash          |
    When Kettle_Kat redeems "Hydrate!"
    And Kettle_Kat's "Hydrate!" is marked "refunded" on Twitch's own page
    But Twitch doesn't tell ShowSteward
    And I accept Kettle_Kat's "Hydrate!"
    Then nobody is waiting in Reward requests
    And nothing shows on stream

  @core @9b/rule-editor-rewards
  Scenario: A rule can mark a reward as done
    Given I have the channel reward "Hydrate!", with:
      | what          | is                    |
      | When redeemed | I'll approve each one |
    And I have the rule "All done", with:
      | what        | is                                           |
      | Starts when | A channel point reward is redeemed: Hydrate! |
      | Step 1      | Mark a reward as done                        |
    When Kettle_Kat redeems "Hydrate!"
    Then on Twitch, Kettle_Kat's "Hydrate!" is "done"

  @screen @viewers/reward-menu-in-a-rule
  Scenario: A rule can't mark a reward made on Twitch as done
    Given I have these channel rewards:
      | name        | made on     |
      | Pick a song | Twitch      |
      | Hydrate!    | ShowSteward |
    And I have the rule "Song time", with:
      | what        | is                                 |
      | Starts when | A channel point reward is redeemed |
    When I open the rule "Song time"
    And I add the step "Mark a reward as done"
    Then I can choose these for "Which reward":
      | choice                       |
      | Any reward                   |
      | Hydrate!                     |
      | Pick a song (made on Twitch) |
    When I choose "Pick a song (made on Twitch)" for "Which reward"
    Then the page says '"Pick a song" was made on Twitch, so ShowSteward cannot mark it.'
    And I can press "recreate it in ShowSteward"
