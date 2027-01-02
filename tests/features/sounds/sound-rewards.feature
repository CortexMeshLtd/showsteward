Feature: A channel point reward plays a sound

  Background:
    Given my channel is an Affiliate
    And my overlay is open in OBS
    And I have the sound "#airhorn", with:
      | what | is          |
      | File | airhorn.wav |
      | Wait | 30 seconds  |

  @core @82/channel-point-reward
  Scenario: A sound's reward, from switching it on to deleting the sound
    Given I am live
    When I change the sound "#airhorn" to have:
      | what                          | is |
      | A channel point reward for it | On |
    Then Twitch is sent:
      | what       | is                |
      | New reward | #airhorn, for 500 |
    And the channel reward "#airhorn" has:
      | what       | is                       |
      | What plays | Plays the sound #airhorn |
    When Kettle_Kat says "#airhorn" in chat
    Then the sound "#airhorn" plays
    When what viewers hear finishes
    And Rookwood redeems "#airhorn"
    Then the sound "#airhorn" plays
    And Rookwood's reward alert doesn't play
    And Twitch is sent:
      | what                  | is   |
      | Rookwood's redemption | Done |
    When I delete the sound "#airhorn"
    Then Twitch is sent:
      | what            | is      |
      | Reward #airhorn | Deleted |
    And I have the file "airhorn.wav"

  @core @sounds/reward-only
  Scenario: A sound that only its reward plays can't be played from chat
    Given I am live
    And the sound "#airhorn" has a channel point reward
    When I change the sound "#airhorn" to have:
      | what             | is  |
      | Played from chat | Off |
    And Kettle_Kat says "#airhorn" in chat
    Then the sound "#airhorn" doesn't play
    When Kettle_Kat redeems "#airhorn"
    Then the sound "#airhorn" plays

  @core @sounds/reward-paused
  Scenario: The reward can't be redeemed while its sound, or all sounds, are off
    Given the sound "#airhorn" has a channel point reward
    When I turn off the sound "#airhorn"
    Then the reward "#airhorn" can't be redeemed on Twitch
    When I turn on the sound "#airhorn"
    Then the reward "#airhorn" can be redeemed on Twitch
    When I turn off "Sounds on"
    Then the reward "#airhorn" can't be redeemed on Twitch
    When I turn on "Sounds on"
    Then the reward "#airhorn" can be redeemed on Twitch

  @core @sounds/reward-not-played-refunded
  Scenario: The points go back when the sound doesn't play
    Given the sound "#airhorn" has a channel point reward
    When I turn off the sound "#airhorn"
    And Kettle_Kat redeems "#airhorn"
    Then the sound "#airhorn" doesn't play
    And Twitch is sent:
      | what                    | is                |
      | Reward #airhorn         | Paused            |
      | Kettle_Kat's redemption | Points given back |
    And Activity says "#airhorn is off, so the points went back"
    When I turn on the sound "#airhorn"
    And OBS closes
    And Rookwood redeems "#airhorn"
    And 10 seconds pass
    Then the sound "#airhorn" doesn't play
    And Twitch is sent:
      | what                  | is                |
      | Reward #airhorn       | On                |
      | Rookwood's redemption | Points given back |

  @core @sounds/reward-taken-out
  Scenario: The points go back when I take a waiting sound out
    Given the sound "#airhorn" has a channel point reward
    And alerts are paused
    When Kettle_Kat redeems "#airhorn"
    And I take out "#airhorn"
    Then nothing is waiting
    And Twitch is sent:
      | what                    | is                |
      | Kettle_Kat's redemption | Points given back |
