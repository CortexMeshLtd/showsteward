Feature: Warnings when the stream is in trouble

  @core @obs/muted-mic-when-it-matters
  Scenario: A muted microphone is only a problem when viewers should hear it
    Given OBS has the scenes:
      | scene    | sources |
      | Gameplay | Mic/Aux |
      | BRB      |         |
    And the scene on air is "Gameplay"
    And I am not live
    When the source "Mic/Aux" is muted in OBS
    Then I am warned of nothing
    When my stream starts
    Then I am warned only of "Mic muted"
    When I switch to the scene "BRB"
    Then I am warned of nothing

  @core @obs/when-warnings-start @obs/when-warnings-stay-away @obs/when-warnings-go
  Scenario Outline: A warning starts when it is worth knowing, and goes only when it is really over
    Given I am live
    And OBS is recording
    When OBS has "<figure>" at "<a small hiccup>"
    Then I am warned of nothing
    When OBS has "<figure>" at "<trouble>"
    Then I am warned only of "<warning>"
    When OBS has "<figure>" at "<better>"
    Then I am warned only of "<warning>"
    When OBS has "<figure>" at "<over>"
    Then I am warned of nothing

    Examples:
      | figure          | a small hiccup | trouble | better | over | warning         |
      | Dropped         | 0.9%           | 1%      | 0.6%   | 0.4% | Frames dropping |
      | Render lag      | 0.9%           | 1%      | 0.6%   | 0.4% | Render lag      |
      | Encoder lag     | 0.9%           | 1%      | 0.6%   | 0.4% | Encoder lag     |
      | CPU             | 79%            | 80%     | 66%    | 64%  | CPU high        |
      | Free disk space | 5.1 GB         | 4.9 GB  | 5.9 GB | 6 GB | Disk low        |

  @core @obs/dropping-ends-with-stream
  Scenario: Trouble with the stream ends when the stream does
    Given I am live
    When OBS has "Dropped" at "1%"
    Then I am warned only of "Frames dropping"
    When my stream ends
    Then I am warned of nothing
    When my stream starts
    And OBS loses the streaming service and tries again
    Then I am warned only of "Reconnecting"

  @core @obs/disk-only-while-recording @obs/disk-low-words
  Scenario: A nearly full disk only matters while I record
    Given OBS is connected
    When OBS has "Free disk space" at "2.9 GB"
    Then I am warned of nothing
    When OBS starts recording
    Then I am warned only of "Disk low"
    And Diagnostics says "Only 2.9 GB of disk space is left for the recording. Free some space, or the recording stops when the disk is full."

  @screen @obs/warning-on-the-panel @obs/two-problems-counted
  Scenario Outline: The panel names one warning, and counts several
    Given I am live
    And the OBS panel says "Healthy"
    When OBS warns of "<first>"
    Then the OBS panel says "<first>" in <colour>
    When OBS warns of "<second>"
    Then the OBS panel says "<count>" in <colour>

    Examples:
      | first           | colour | second          | count      |
      | Mic muted       | red    | Frames dropping | 2 problems |
      | Frames dropping | red    | Reconnecting    | 2 problems |
      | Reconnecting    | red    | CPU high        | 1 problem  |
      | Render lag      | amber  | Encoder lag     | 2 warnings |
      | Encoder lag     | amber  | CPU high        | 2 warnings |
      | CPU high        | amber  | Encoder lag     | 2 warnings |
      | Disk low        | amber  | CPU high        | 2 warnings |

  @screen @2a/mic-muted-while-streaming
  Scenario: Unmuting my microphone from the dashboard
    Given OBS has the scenes:
      | scene    | sources | layout |
      | Gameplay | Mic/Aux | Main   |
    And I am live
    And the pill at the top says "All good"
    When the source "Mic/Aux" is muted in OBS
    Then the dashboard says "Your microphone is muted in OBS"
    And "Your microphone is muted in OBS" is red
    And the pill at the top says "1 problem" in red
    And the OBS panel says "Mic muted" in red
    When I press "Unmute"
    Then the source "Mic/Aux" isn't muted in OBS
    And the dashboard doesn't say "Your microphone is muted in OBS"
    And the pill at the top says "All good"
    And the OBS panel says "Healthy"

  @screen @2a/warning-details-bring-panel-back @obs/disk-low-on-the-strip
  Scenario: What the strips say, and Details that finds its panel
    Given OBS is recording
    And the dashboard is open
    When I press "OBS panel options"
    And I press "Remove from the dashboard"
    And OBS has "Free disk space" at "2.9 GB"
    Then the dashboard says "Low disk space while recording"
    And "Low disk space while recording" is amber
    And the dashboard says "2.9 GB left. Free some space, or the recording stops when the disk is full."
    When OBS warns of "Render lag"
    And I press "Details"
    Then the OBS panel is on my dashboard
    And the details of the OBS panel are open
