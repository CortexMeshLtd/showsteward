Feature: Rewards waiting for my yes

  Background:
    Given I am signed in to Twitch
    And I have the channel reward "Name a chicken", with:
      | what          | is                    |
      | Cost          | 300                   |
      | When redeemed | I'll approve each one |

  @screen @viewers/reward-requests-list
  Scenario: Put Reward requests on my dashboard, and accept one
    Given it is "20:31"
    When I add the panel "Reward requests"
    Then the Reward requests panel is on my dashboard
    And the Reward requests panel says "Nothing waiting"
    When Rookwood redeems "Name a chicken" with "Henrietta"
    Then the Reward requests panel says:
      | words                            |
      | 1 waiting                        |
      | Rookwood redeemed Name a chicken |
      | 300 points · 20:31               |
      | Henrietta                        |
    When I press "Accept" on Rookwood's line
    Then I am told "Accepted Rookwood's Name a chicken"
    And the Reward requests panel says "Nothing waiting"

  @screen @viewers/reward-requests-icon
  Scenario: Answer from the Reward requests icon
    Given the Reward requests icon is in the bar
    And Kettle_Kat redeemed "Name a chicken"
    And Rookwood redeemed "Name a chicken"
    When I press "Reward requests, 2 waiting"
    Then I can press:
      | button                                    |
      | Refund Kettle_Kat redeemed Name a chicken |
      | Done: Kettle_Kat redeemed Name a chicken  |
      | Refund Rookwood redeemed Name a chicken   |
      | Done: Rookwood redeemed Name a chicken    |
    When I press "Refund" on Kettle_Kat's line
    Then I am told "Refunded 300 points to Kettle_Kat"
    And the page has no "Refund Kettle_Kat redeemed Name a chicken"
    When Rookwood's "Name a chicken" is marked "refunded" on Twitch's own page
    But Twitch doesn't tell ShowSteward
    And I press "Done" on Rookwood's line
    Then I am told "Already dealt with"
    And the page has no "Done: Rookwood redeemed Name a chicken"
