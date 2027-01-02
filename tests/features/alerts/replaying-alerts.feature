Feature: Playing an alert again

  @core @2b/replay-from-activity
  Scenario: Replaying a test, while another alert is on
    When I send a test follow
    And all the alerts have played
    And SubSam subscribes at tier 1
    And I replay the follow alert
    Then SubSam's sub alert is playing
    And the follow alert is waiting
    When SubSam's sub alert finishes
    And 2 seconds pass
    Then the follow alert plays

  @core @alerts/replay-a-skipped-one
  Scenario: Replaying alerts that were skipped, waited too long or were cleared
    Given "Longest an alert may wait" is set to "5 minutes"
    And SubSam's follow alert is playing
    When I press "Skip this alert"
    And I press "Pause alerts"
    And Kettle_Kat follows me
    And 5 minutes pass
    Then 0 alerts are waiting
    When Rookwood follows me
    And I press "Clear waiting alerts"
    And I let alerts play again
    And I replay SubSam's follow alert
    Then SubSam's follow alert plays
    When all the alerts have played
    And I replay Kettle_Kat's follow alert
    Then Kettle_Kat's follow alert plays
    When all the alerts have played
    And I replay Rookwood's follow alert
    Then Rookwood's follow alert plays

  @core @alerts/not-shown-without-overlay
  Scenario: Alerts with no overlay to show them, and replaying one once OBS is open
    Given I am live
    And Ko-fi is connected
    And OBS is closed
    When Kettle_Kat follows me
    And 10 seconds pass
    Then Kettle_Kat's follow alert doesn't play
    And 0 alerts are waiting
    When I test the cheer alert
    And Rookwood donates £5.00 on Ko-fi
    And 20 seconds pass
    Then the cheer alert doesn't play
    And the donation from Rookwood is only listed, as "It did not show on stream: no overlay page was open in OBS. Check that OBS is open and the scene on air holds its layout's source, then replay it from Activity."
    When OBS opens
    And I replay Kettle_Kat's follow alert
    Then Kettle_Kat's follow alert plays
    When all the alerts have played
    And I replay the cheer alert
    Then the cheer alert plays

  @screen @alerts/did-not-play-note
  Scenario: What Activity says about alerts that didn't play
    Given these alerts didn't play:
      | who        | alert  | because                              |
      | Kettle_Kat | follow | it waited longer than I allow        |
      | Rookwood   | follow | I never approved it                  |
      | SubSam     | cheer  | 50 were waiting already              |
      | VipVera    | follow | I skipped it                         |
      | NewHere    | follow | it was joined to an earlier follow's |
      | ModMina    | follow | no overlay was open in OBS           |
    When I open the dashboard
    Then these lines of Activity say:
      | line                    | says                         |
      | Kettle_Kat followed     | Waited too long              |
      | Rookwood followed       | Waited too long              |
      | SubSam cheered 100 bits | Did not play                 |
      | VipVera followed        | Skipped                      |
      | NewHere followed        | Joined with other follows    |
      | ModMina followed        | Not shown: no overlay in OBS |
    And each of them can be replayed
    When I press "Replay" on Kettle_Kat's line
    Then the Activity panel says "Playing: Replay: Follow alert · Kettle_Kat"
