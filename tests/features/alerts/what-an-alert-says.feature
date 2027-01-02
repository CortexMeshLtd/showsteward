Feature: What an alert says and how long it stays

  @core @5/own-second-line @5/how-long-it-stays
  Scenario: My own words, no second line, and a time I set
    Given the follow alert has:
      | what        | is                      |
      | First line  | {user} joined the party |
      | Second line |                         |
    And the cheer alert has:
      | what              | is               |
      | Second line       | You are a legend |
      | How long it stays | 10 seconds       |
    When Kettle_Kat follows me
    Then viewers see "Kettle_Kat joined the party"
    And the alert on stream has no second line
    When all the alerts have played
    And I test the cheer alert
    Then viewers see "You are a legend"
    When 9 seconds pass
    Then the cheer alert is playing
    When 1 second passes
    Then nothing shows on stream

  @core @alerts/lucky-gift-names-who-got-it
  Scenario: A sub for whoever is lucky says at once who got it
    Given the gift alert has:
      | what       | is                            |
      | First line | {user} gave {recipient} a sub |
    When Kettle_Kat gifts a sub to whoever is lucky, and Rookwood gets it
    Then viewers see "Kettle_Kat gave Rookwood a sub"

  @screen @real-overlay @5/message-line-off
  Scenario: Leaving out what the viewer wrote
    Given the cheer alert has:
      | what                       | is  |
      | Show what the viewer wrote | off |
    When Kettle_Kat cheers 100 bits with "nice build"
    Then viewers see "Kettle_Kat"
    And viewers see "100"
    And viewers don't see "nice build"
    And the alert on stream has no gap where a line is missing

  @core @alerts/reset-keeps-on-or-off
  Scenario Outline: Putting an alert back to how it came
    Given the cheer alert has:
      | what        | is               |
      | First line  | Thank you {user} |
      | Second line | You are a legend |
      | Sizes       | 1,000 or more    |
    And the cheer alert <was changed or not> in the rule editor
    And the cheer alert is <switch>
    When I put the cheer alert back to how it came
    Then the cheer alert is as it came
    And its own page can change the cheer alert
    And the cheer alert is <switch>

    Examples:
      | was changed or not | switch |
      | wasn't changed     | on     |
      | wasn't changed     | off    |
      | was changed        | on     |
