Feature: Pausing, skipping and clearing alerts

  @core @2b/pause-queues-alerts
  Scenario: Pausing lets the alert on stream finish, and the next ones wait
    Given Kettle_Kat's follow alert is playing
    When I press "Pause alerts"
    And SubSam subscribes at tier 1
    And Rookwood cheers 100 bits
    Then Kettle_Kat's follow alert is playing
    When Kettle_Kat's follow alert finishes
    And 10 seconds pass
    Then nothing shows on stream
    And 2 alerts are waiting
    When I let alerts play again
    Then the alerts play in this order:
      | who      | alert |
      | SubSam   | sub   |
      | Rookwood | cheer |

  @core @2b/skip-and-clear
  Scenario: Skipping the alert on stream, and clearing the ones after it
    When I send a test follow
    And I send a test sub
    And I send a test cheer
    Then the follow alert is playing
    And 2 alerts are waiting
    When I press "Skip this alert"
    Then the follow alert is taken off stream
    And the sub alert plays
    When I press "Clear waiting alerts"
    Then the sub alert is playing
    And 0 alerts are waiting
    When all the alerts have played
    Then the cheer alert doesn't play

  @core @2b/clear-keeps-cheers
  Scenario: Clearing keeps what somebody paid for with real money
    Given alerts are paused
    And these alerts are waiting:
      | alert                              |
      | a cheer from Kettle_Kat            |
      | a follow                           |
      | a raid                             |
      | a channel point reward             |
      | something bought in Coins          |
      | a test cheer                       |
      | a cheer I replayed                 |
      | a catch-up of 3 follows            |
      | a Power-up                         |
      | a sub                              |
      | a resub                            |
      | gifted subs                        |
      | a sub upgrade                      |
      | a sub paid forward                 |
      | a donation                         |
      | a membership                       |
      | a shop order                       |
      | a commission                       |
      | a gift to chat                     |
      | a wishlist gift                    |
      | a catch-up of a follow and a cheer |
    When I press "Clear waiting alerts"
    Then these alerts are waiting:
      | alert                              |
      | a cheer from Kettle_Kat            |
      | a Power-up                         |
      | a sub                              |
      | a resub                            |
      | gifted subs                        |
      | a sub upgrade                      |
      | a sub paid forward                 |
      | a donation                         |
      | a membership                       |
      | a shop order                       |
      | a commission                       |
      | a gift to chat                     |
      | a wishlist gift                    |
      | a catch-up of a follow and a cheer |
    When I press "Clear waiting alerts"
    Then 14 alerts are waiting
    When I let alerts play again
    And all the alerts have played
    Then Kettle_Kat's cheer alert plays

  @core @alerts/clear-stops-its-scene-change
  Scenario: A cleared alert doesn't switch my scene later
    Given the scene on air is "Gaming"
    And the follow alert has:
      | what             | is   |
      | Switch OBS scene | Zoom |
    And SubSam's sub alert is playing
    When Kettle_Kat follows me
    And I press "Clear waiting alerts"
    And all the alerts have played
    Then Kettle_Kat's follow alert doesn't play
    And the scene on air is "Gaming"
